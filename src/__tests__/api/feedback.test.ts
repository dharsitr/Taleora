import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";

describe("Feedback API (/api/feedback)", () => {
  let POST: (req: NextRequest) => Promise<Response>;
  const originalEnv = process.env;

  beforeAll(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_12345";
    const mod = await import("@/app/api/feedback/route");
    POST = mod.POST;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_12345";
    vi.restoreAllMocks();
  });

  it("rejects invalid email and short message with 400", async () => {
    const req = new NextRequest("http://localhost:3000/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.1.1.1" },
      body: JSON.stringify({
        name: "A",
        email: "not-an-email",
        category: "general",
        subject: "Hi",
        message: "short",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toBe("Validation Error");
  });

  it("delivers feedback to taleora.offical@gmail.com via Resend when configured", async () => {
    process.env.RESEND_API_KEY = "re_test_key";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: "email_123" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const req = new NextRequest("http://localhost:3000/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.1.1.2" },
      body: JSON.stringify({
        name: "Elena Reader",
        email: "elena@example.com",
        category: "feature",
        subject: "Love the Obsidian theme",
        message: "The nocturnal library redesign looks super clean and readable!",
        rating: 5,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.deliveredTo).toBe("taleora.offical@gmail.com");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const sentPayload = JSON.parse(init.body as string);
    expect(sentPayload.to).toEqual(["taleora.offical@gmail.com"]);
    expect(sentPayload.reply_to).toBe("elena@example.com");
  });

  it("returns 503 with mailto fallback to taleora.offical@gmail.com when no email provider is configured", async () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.FEEDBACK_WEBHOOK_URL;

    const req = new NextRequest("http://localhost:3000/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.1.1.3" },
      body: JSON.stringify({
        name: "Marcus",
        email: "marcus@example.com",
        category: "bug",
        subject: "Minor typo in settings",
        message: "Just wanted to report a small spacing issue on mobile.",
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.code).toBe("EMAIL_NOT_CONFIGURED");
    expect(json.toEmail).toBe("taleora.offical@gmail.com");
    expect(json.mailtoUrl).toContain("mailto:taleora.offical%40gmail.com");
  });
});

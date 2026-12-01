import { NextRequest, NextResponse } from "next/server";
import { withApiGateway } from "@/lib/infra/api-gateway";
import { executeResilient } from "@/lib/infra/resilience";
import { logger } from "@/lib/infra/logger";
import { sanitizeText } from "@/lib/security/validation";

const DEFAULT_FEEDBACK_TO = "taleora.offical@gmail.com";
const VALID_CATEGORIES = ["bug", "feature", "content", "general"] as const;
type FeedbackCategory = (typeof VALID_CATEGORIES)[number];

interface FeedbackPayload {
  name: string;
  email: string;
  category: FeedbackCategory;
  subject: string;
  message: string;
  rating?: number;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function validateFeedbackBody(raw: unknown): {
  success: boolean;
  data?: FeedbackPayload;
  errors?: string[];
} {
  if (!raw || typeof raw !== "object") {
    return { success: false, errors: ["Request body must be a JSON object."] };
  }

  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];

  const name = sanitizeText(typeof obj.name === "string" ? obj.name : "").trim();
  const email = sanitizeText(typeof obj.email === "string" ? obj.email : "").trim();
  const categoryRaw = typeof obj.category === "string" ? obj.category.toLowerCase() : "general";
  const category: FeedbackCategory = (VALID_CATEGORIES as readonly string[]).includes(categoryRaw)
    ? (categoryRaw as FeedbackCategory)
    : "general";
  const subject = sanitizeText(typeof obj.subject === "string" ? obj.subject : "").trim();
  const message = sanitizeText(typeof obj.message === "string" ? obj.message : "").trim();

  let rating: number | undefined;
  if (obj.rating !== undefined && obj.rating !== null) {
    const n = Number(obj.rating);
    if (!Number.isInteger(n) || n < 1 || n > 5) {
      errors.push("Rating must be an integer between 1 and 5.");
    } else {
      rating = n;
    }
  }

  if (name.length < 2 || name.length > 100) {
    errors.push("Name must be between 2 and 100 characters.");
  }
  if (!isValidEmail(email)) {
    errors.push("Please provide a valid email address.");
  }
  if (subject.length < 3 || subject.length > 160) {
    errors.push("Subject must be between 3 and 160 characters.");
  }
  if (message.length < 10 || message.length > 4000) {
    errors.push("Message must be between 10 and 4000 characters.");
  }

  if (errors.length > 0) {
    return { success: false, errors };
  }

  return {
    success: true,
    data: { name, email, category, subject, message, rating },
  };
}

export async function POST(req: NextRequest) {
  return withApiGateway(
    req,
    {
      endpointName: "feedback:submit",
      rateLimitPolicy: "storyPublish",
      requireAuth: false,
      idempotent: true,
      requireJsonBody: true,
      maxBodyBytes: 64 * 1024, // 64KB
    },
    async (ctx) => {
      let rawBody: unknown;
      try {
        rawBody = await req.json();
      } catch {
        return NextResponse.json(
          { error: "Bad Request", message: "Invalid JSON body." },
          { status: 400 }
        );
      }

      const validation = validateFeedbackBody(rawBody);
      if (!validation.success || !validation.data) {
        return NextResponse.json(
          {
            error: "Validation Error",
            message: validation.errors?.[0] || "Invalid feedback input.",
            details: validation.errors,
          },
          { status: 400 }
        );
      }

      const feedback = validation.data;
      const toEmail = process.env.FEEDBACK_TO_EMAIL || DEFAULT_FEEDBACK_TO;
      const resendApiKey = process.env.RESEND_API_KEY;
      const webhookUrl = process.env.FEEDBACK_WEBHOOK_URL;
      const fromEmail = process.env.FEEDBACK_FROM_EMAIL || "Taleora Feedback <onboarding@resend.dev>";

      const categoryLabel = feedback.category.toUpperCase();
      const emailSubject = `[Taleora Feedback · ${categoryLabel}] ${feedback.subject}`;
      const textBody = [
        `New feedback submitted on Taleora`,
        `Request ID: ${ctx.requestId}`,
        `Category: ${feedback.category}`,
        `From: ${feedback.name} <${feedback.email}>`,
        feedback.rating ? `Rating: ${feedback.rating}/5` : null,
        ``,
        `Message:`,
        feedback.message,
      ]
        .filter((line) => line !== null)
        .join("\n");

      // 1. Primary: Send via Resend API if configured
      if (resendApiKey) {
        await executeResilient("feedback-email", async () => {
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: fromEmail,
              to: [toEmail],
              reply_to: feedback.email,
              subject: emailSubject,
              text: textBody,
            }),
          });

          if (!res.ok) {
            const errText = await res.text().catch(() => "Unknown Resend error");
            throw new Error(`Email delivery failed (${res.status}): ${errText}`);
          }
          return res.json();
        });

        logger.info("Feedback email delivered via Resend", {
          requestId: ctx.requestId,
          traceId: ctx.traceId,
          category: feedback.category,
          toEmail,
        });

        return NextResponse.json(
          {
            success: true,
            deliveredTo: toEmail,
            provider: "resend",
            requestId: ctx.requestId,
            message: `Thank you! Your feedback has been sent to ${toEmail}.`,
          },
          { status: 200 }
        );
      }

      // 2. Secondary: Forward to configured webhook relay if present
      if (webhookUrl) {
        await executeResilient("feedback-webhook", async () => {
          const res = await fetch(webhookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              to: toEmail,
              ...feedback,
              subject: emailSubject,
              requestId: ctx.requestId,
              submittedAt: new Date().toISOString(),
            }),
          });
          if (!res.ok) {
            throw new Error(`Webhook relay failed (${res.status})`);
          }
        });

        logger.info("Feedback delivered via webhook relay", {
          requestId: ctx.requestId,
          traceId: ctx.traceId,
          category: feedback.category,
          toEmail,
        });

        return NextResponse.json(
          {
            success: true,
            deliveredTo: toEmail,
            provider: "webhook",
            requestId: ctx.requestId,
            message: `Thank you! Your feedback has been forwarded to ${toEmail}.`,
          },
          { status: 200 }
        );
      }

      // 3. No server mail provider configured — return honest 503 with pre-filled mailto fallback
      logger.warn("Feedback email provider not configured (RESEND_API_KEY / FEEDBACK_WEBHOOK_URL missing)", {
        requestId: ctx.requestId,
        traceId: ctx.traceId,
        toEmail,
      });

      const mailtoUrl = `mailto:${encodeURIComponent(toEmail)}?subject=${encodeURIComponent(
        emailSubject
      )}&body=${encodeURIComponent(textBody)}`;

      return NextResponse.json(
        {
          error: "Email Service Not Configured",
          code: "EMAIL_NOT_CONFIGURED",
          toEmail,
          mailtoUrl,
          requestId: ctx.requestId,
          message: `Server email delivery is not configured yet. Please send directly to ${toEmail} using your email app.`,
        },
        { status: 503 }
      );
    }
  );
}

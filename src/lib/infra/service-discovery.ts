/**
 * Service Discovery Registry for Taleora.
 * Supports:
 * - Kubernetes-native DNS discovery (`*.svc.cluster.local`) when running in K8s
 * - Environment-variable endpoint overrides for Docker Compose / multi-host deployments
 * - Managed external Supabase service endpoints
 * - Live health status tracking
 */

export type ServiceDiscoveryMode = "kubernetes-dns" | "docker-compose" | "managed-external" | "local";

export interface DiscoveredService {
  name: string;
  endpoint: string;
  mode: ServiceDiscoveryMode;
  healthPath?: string;
  status: "healthy" | "degraded" | "unhealthy" | "unknown";
  lastCheckedAt: string | null;
}

function detectRuntimeMode(): ServiceDiscoveryMode {
  if (process.env.KUBERNETES_SERVICE_HOST) return "kubernetes-dns";
  if (process.env.DOCKER_COMPOSE_ENV === "true") return "docker-compose";
  return "local";
}

function buildServiceCatalog(): Map<string, DiscoveredService> {
  const mode = detectRuntimeMode();
  const k8sNamespace = process.env.K8S_NAMESPACE || "taleora";
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");

  const catalog = new Map<string, DiscoveredService>();

  const webEndpoint =
    process.env.TALEORA_WEB_INTERNAL_URL ||
    (mode === "kubernetes-dns"
      ? `http://taleora-web.${k8sNamespace}.svc.cluster.local:3000`
      : mode === "docker-compose"
      ? "http://taleora-app:3000"
      : process.env.NEXT_PUBLIC_APP_URL || "http://127.0.0.1:3000");

  catalog.set("taleora-web", {
    name: "taleora-web",
    endpoint: webEndpoint,
    mode,
    healthPath: "/api/health/ready",
    status: "healthy",
    lastCheckedAt: new Date().toISOString(),
  });

  if (supabaseUrl) {
    catalog.set("supabase-db", {
      name: "supabase-db",
      endpoint: `${supabaseUrl}/rest/v1`,
      mode: "managed-external",
      status: "unknown",
      lastCheckedAt: null,
    });
    catalog.set("supabase-auth", {
      name: "supabase-auth",
      endpoint: `${supabaseUrl}/auth/v1`,
      mode: "managed-external",
      status: "unknown",
      lastCheckedAt: null,
    });
    catalog.set("supabase-storage", {
      name: "supabase-storage",
      endpoint: `${supabaseUrl}/storage/v1`,
      mode: "managed-external",
      status: "unknown",
      lastCheckedAt: null,
    });
    catalog.set("supabase-realtime", {
      name: "supabase-realtime",
      endpoint: supabaseUrl.replace(/^https:/, "wss:") + "/realtime/v1",
      mode: "managed-external",
      status: "unknown",
      lastCheckedAt: null,
    });
  }

  return catalog;
}

class ServiceDiscoveryRegistry {
  private services: Map<string, DiscoveredService>;

  constructor() {
    this.services = buildServiceCatalog();
  }

  public resolve(serviceName: string): DiscoveredService | null {
    return this.services.get(serviceName) || null;
  }

  public updateStatus(
    serviceName: string,
    status: DiscoveredService["status"]
  ): void {
    const existing = this.services.get(serviceName);
    if (existing) {
      existing.status = status;
      existing.lastCheckedAt = new Date().toISOString();
    }
  }

  public listAll(): DiscoveredService[] {
    return Array.from(this.services.values());
  }
}

const globalForDiscovery = globalThis as unknown as {
  taleoraServiceDiscovery?: ServiceDiscoveryRegistry;
};

export const serviceDiscovery =
  globalForDiscovery.taleoraServiceDiscovery ||
  (globalForDiscovery.taleoraServiceDiscovery = new ServiceDiscoveryRegistry());

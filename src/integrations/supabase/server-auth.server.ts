import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";

export class AuthHttpError extends Error {
  constructor(
    public readonly status: 401 | 403 | 500,
    message: string,
  ) {
    super(message);
    this.name = "AuthHttpError";
  }
}

export function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

export function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );

    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }

    // New Supabase API keys are opaque strings, not bearer JWTs.
    if (
      isNewSupabaseApiKey(supabaseKey) &&
      headers.get("Authorization") === `Bearer ${supabaseKey}`
    ) {
      headers.delete("Authorization");
    }

    headers.set("apikey", supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

function getSupabaseServerConfig(): { url: string; publishableKey: string } | null {
  const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
  const url =
    process.env["SUPABASE_URL"] ||
    process.env["VITE_SUPABASE_URL"] ||
    metaEnv?.["VITE_SUPABASE_URL"];
  const publishableKey =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ||
    process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
    metaEnv?.["VITE_SUPABASE_PUBLISHABLE_KEY"];

  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}

export type AuthenticatedRequestContext = {
  supabase: SupabaseClient<Database>;
  userId: string;
  claims: Record<string, unknown>;
  token: string;
};

export type AuthenticateDeps = {
  createClientFn?: typeof createClient<Database>;
  config?: { url: string; publishableKey: string } | null;
};

/**
 * Verifies a Bearer JWT from an incoming HTTP Request using the exact pattern
 * from auth-middleware.ts (new-key header handling + supabase.auth.getClaims).
 */
export async function authenticateSupabaseRequest(
  request: Request,
  deps?: AuthenticateDeps,
): Promise<AuthenticatedRequestContext> {
  if (!request?.headers) {
    throw new AuthHttpError(401, "Unauthorized: Missing request headers.");
  }

  const authHeader = request.headers.get("authorization");
  if (!authHeader) {
    throw new AuthHttpError(401, "Unauthorized: Authorization header is required.");
  }

  if (!authHeader.startsWith("Bearer ")) {
    throw new AuthHttpError(401, "Unauthorized: Only Bearer tokens are supported.");
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token || token.split(".").length !== 3) {
    throw new AuthHttpError(401, "Unauthorized: Invalid bearer token.");
  }

  const config = deps?.config !== undefined ? deps.config : getSupabaseServerConfig();
  if (!config) {
    console.error("[Supabase Auth] Missing Supabase server configuration.");
    throw new AuthHttpError(500, "Authentication service is currently unavailable.");
  }

  const clientFactory = deps?.createClientFn ?? createClient<Database>;
  const supabase = clientFactory(config.url, config.publishableKey, {
    global: {
      fetch: createSupabaseFetch(config.publishableKey),
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
    auth: {
      storage: undefined,
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data, error } = await supabase.auth.getClaims(token);
  if (error || !data?.claims) {
    throw new AuthHttpError(401, "Unauthorized: Invalid or expired token.");
  }

  const sub = data.claims["sub"];
  if (typeof sub !== "string" || !sub) {
    throw new AuthHttpError(401, "Unauthorized: User subject missing in token.");
  }

  return {
    supabase,
    userId: sub,
    claims: data.claims as Record<string, unknown>,
    token,
  };
}

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { env } from "next-runtime-env";

const MCP_HOSTNAMES = new Set(["mcp.kan.bn", "mcp-staging.kan.bn"]);

const OAUTH_DISCOVERY_PATHS = new Set([
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-authorization-server",
]);

function oauthDiscoveryKind(pathname: string) {
  if (pathname === "/.well-known/oauth-authorization-server")
    return "authorization-server";
  if (
    pathname === "/.well-known/oauth-protected-resource" ||
    pathname === "/.well-known/oauth-protected-resource/api/mcp"
  )
    return "protected-resource";
  return null;
}

function resolveLoginUrl(request: NextRequest) {
  const publicBaseUrl = env("NEXT_PUBLIC_BASE_URL");

  if (publicBaseUrl?.length) {
    try {
      return new URL("/login", publicBaseUrl);
    } catch {
      // Runtime-injected values may bypass the build-time environment schema.
    }
  }

  return new URL("/login", request.url);
}

export function middleware(request: NextRequest) {
  const host = request.headers.get("host")?.split(":")[0];

  if (
    host &&
    MCP_HOSTNAMES.has(host) &&
    OAUTH_DISCOVERY_PATHS.has(request.nextUrl.pathname)
  ) {
    return new NextResponse(null, { status: 404 });
  }

  // OAuth discovery for the hosted MCP login (served by /api/oauth/metadata).
  const discovery = oauthDiscoveryKind(request.nextUrl.pathname);
  if (discovery && !(host && MCP_HOSTNAMES.has(host))) {
    const url = request.nextUrl.clone();
    url.pathname = `/api/oauth/metadata/${discovery}`;
    url.search = "";
    return NextResponse.rewrite(url);
  }

  if (request.nextUrl.pathname === "/" && host && MCP_HOSTNAMES.has(host)) {
    const url = request.nextUrl.clone();
    url.pathname = "/api/mcp";
    return NextResponse.rewrite(url);
  }

  if (request.nextUrl.pathname === "/") {
    if (env("NEXT_PUBLIC_KAN_ENV") !== "cloud") {
      return NextResponse.redirect(resolveLoginUrl(request));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/api/mcp",
    "/.well-known/oauth-authorization-server",
  ],
};

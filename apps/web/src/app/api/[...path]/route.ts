import type { NextRequest } from "next/server";

const HOP_BY_HOP_HEADERS = new Set([
	"connection",
	"keep-alive",
	"proxy-authenticate",
	"proxy-authorization",
	"te",
	"trailers",
	"transfer-encoding",
	"upgrade",
	"host",
	"content-length",
	"accept-encoding",
]);

const PROXY_TIMEOUT_MS = 15_000;

function getInternalApiBaseUrl(): string {
	return (process.env.INTERNAL_API_URL ?? "http://localhost:3001").replace(
		/\/+$/,
		"",
	);
}

async function proxyRequest(
	request: NextRequest,
	context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
	const { path } = await context.params;
	const targetUrl = new URL(
		`${getInternalApiBaseUrl()}/api/${path.join("/")}${request.nextUrl.search}`,
	);

	const forwardHeaders = new Headers();
	request.headers.forEach((value, key) => {
		if (!HOP_BY_HOP_HEADERS.has(key.toLowerCase())) {
			forwardHeaders.set(key, value);
		}
	});

	const hasBody = request.method !== "GET" && request.method !== "HEAD";
	const body = hasBody ? await request.arrayBuffer() : undefined;

	let upstreamResponse: Response;
	try {
		upstreamResponse = await fetch(targetUrl, {
			method: request.method,
			headers: forwardHeaders,
			body,
			redirect: "manual",
			signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
		});
	} catch {
		return Response.json(
			{ message: "L'API backend est temporairement inaccessible." },
			{ status: 502 },
		);
	}

	const responseHeaders = new Headers();
	upstreamResponse.headers.forEach((value, key) => {
		const lower = key.toLowerCase();
		if (
			lower !== "set-cookie" &&
			lower !== "content-encoding" &&
			lower !== "content-length" &&
			lower !== "transfer-encoding"
		) {
			responseHeaders.set(key, value);
		}
	});

	const getSetCookie = (
		upstreamResponse.headers as Headers & { getSetCookie?: () => string[] }
	).getSetCookie;
	if (typeof getSetCookie === "function") {
		for (const cookie of getSetCookie.call(upstreamResponse.headers)) {
			responseHeaders.append("set-cookie", cookie);
		}
	} else {
		const singleCookie = upstreamResponse.headers.get("set-cookie");
		if (singleCookie) {
			responseHeaders.append("set-cookie", singleCookie);
		}
	}

	return new Response(upstreamResponse.body, {
		status: upstreamResponse.status,
		statusText: upstreamResponse.statusText,
		headers: responseHeaders,
	});
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PATCH = proxyRequest;
export const PUT = proxyRequest;
export const DELETE = proxyRequest;

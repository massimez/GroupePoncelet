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
// Allow room for multipart headers around a 2 MiB CSV.
const MAX_REQUEST_BYTES = 2 * 1024 * 1024 + 64 * 1024;

class RequestTooLargeError extends Error {}

async function readRequestBody(
	request: NextRequest,
	signal: AbortSignal,
): Promise<ArrayBuffer | undefined> {
	if (!request.body) return undefined;
	if (Number(request.headers.get("content-length")) > MAX_REQUEST_BYTES) {
		throw new RequestTooLargeError();
	}

	const reader = request.body.getReader();
	const cancel = () => void reader.cancel().catch(() => undefined);
	signal.addEventListener("abort", cancel, { once: true });
	try {
		const chunks: Uint8Array[] = [];
		let size = 0;
		signal.throwIfAborted();
		for (;;) {
			const { done, value } = await reader.read();
			signal.throwIfAborted();
			if (done) break;
			size += value.byteLength;
			if (size > MAX_REQUEST_BYTES) {
				cancel();
				throw new RequestTooLargeError();
			}
			chunks.push(value);
		}
		const body = new Uint8Array(size);
		let offset = 0;
		for (const chunk of chunks) {
			body.set(chunk, offset);
			offset += chunk.byteLength;
		}
		return body.buffer;
	} finally {
		signal.removeEventListener("abort", cancel);
		reader.releaseLock();
	}
}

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
	const deadline = AbortSignal.timeout(PROXY_TIMEOUT_MS);
	const signal = AbortSignal.any([request.signal, deadline]);

	let upstreamResponse: Response;
	try {
		const body = hasBody ? await readRequestBody(request, signal) : undefined;
		upstreamResponse = await fetch(targetUrl, {
			method: request.method,
			headers: forwardHeaders,
			body,
			redirect: "manual",
			signal,
		});
	} catch (error) {
		if (error instanceof RequestTooLargeError) {
			return Response.json(
				{ message: "La taille de la requête dépasse la limite autorisée." },
				{ status: 413 },
			);
		}
		if (deadline.aborted) {
			return Response.json(
				{ message: "Le délai de traitement de la requête est dépassé." },
				{ status: 504 },
			);
		}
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

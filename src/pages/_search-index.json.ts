import type { APIRoute } from "astro";
import { getIndex } from "../apps";

/** Written once at build time; /search loads it when the page opens. */
export const GET: APIRoute = async () =>
  new Response(JSON.stringify(await getIndex()), {
    headers: { "Content-Type": "application/json" },
  });

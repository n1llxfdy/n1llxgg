import { head } from "@vercel/blob";

const noExiste = () => new Response("No existe", { status: 404 });

export async function GET(req) {
  const u = new URL(req.url);
  const nombre = u.searchParams.get("n") || u.pathname.slice(1);
  if (!/^([a-z0-9]{8}|\d+)\.(png|jpg|gif|webp)$/.test(nombre)) return noExiste();
  let info;
  try {
    info = await head(`f/${nombre}`);
  } catch {
    return noExiste();
  }
  const r = await fetch(info.url);
  if (!r.ok) return noExiste();
  return new Response(r.body, {
    headers: {
      "Content-Type": info.contentType,
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

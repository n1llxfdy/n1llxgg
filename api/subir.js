import { put, get, del } from "@vercel/blob";
import { randomInt } from "node:crypto";

const PARTE = 3 * 1024 * 1024;
const MAX = 25 * 1024 * 1024;
const MAX_PARTES = Math.ceil(MAX / PARTE);

function tipo(b) {
  const txt = (i, n) => String.fromCharCode(...b.slice(i, i + n));
  if (b[0] === 0x89 && txt(1, 3) === "PNG") return ["png", "image/png"];
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ["jpg", "image/jpeg"];
  if (txt(0, 4) === "GIF8") return ["gif", "image/gif"];
  if (txt(0, 4) === "RIFF" && txt(8, 4) === "WEBP") return ["webp", "image/webp"];
  return null;
}

// Código aleatorio de 8 caracteres (a-z, 0-9): 36^8 = 2.8 billones de combinaciones
const ALFABETO = "abcdefghijklmnopqrstuvwxyz0123456789";
const codigo = () => Array.from({ length: 8 }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");

const error = (mensaje, status = 400) => Response.json({ error: mensaje }, { status });

export async function POST(req) {
  const q = new URL(req.url).searchParams;
  const id = q.get("id") || "";
  if (!/^[a-f0-9]{20}$/.test(id)) return error("ID inválido");
  const pedazo = (n) => `tmp/${id}/${n}`;

  if (q.has("parte")) {
    const n = Number(q.get("parte"));
    if (!Number.isInteger(n) || n < 0 || n >= MAX_PARTES) return error("Pedazo inválido");
    const datos = Buffer.from(await req.arrayBuffer());
    if (!datos.length || datos.length > PARTE) return error("Pedazo demasiado grande", 413);
    if (n === 0 && !tipo(datos.subarray(0, 16))) return error("Solo imágenes (png, jpg, gif, webp)", 415);
    await put(pedazo(n), datos, { access: "public", allowOverwrite: true, contentType: "application/octet-stream" });
    return Response.json({ ok: true });
  }

  const total = Number(q.get("total"));
  if (!Number.isInteger(total) || total < 1 || total > MAX_PARTES) return error("Total inválido");
  const partes = [];
  for (let n = 0; n < total; n++) {
    const r = await get(pedazo(n), { access: "public", useCache: false });
    if (!r) return error("Faltan pedazos, intenta otra vez");
    partes.push(Buffer.from(await new Response(r.stream).arrayBuffer()));
  }
  const archivo = Buffer.concat(partes);
  const t = tipo(archivo.subarray(0, 16));
  if (!t || archivo.length > MAX) return error("Archivo no permitido o muy grande", 413);
  let nombre;
  for (let i = 0; ; i++) {
    nombre = `${codigo()}.${t[0]}`;
    try {
      await put(`f/${nombre}`, archivo, { access: "public", contentType: t[1], allowOverwrite: false });
      break;
    } catch (e) {
      // Solo se reintenta si el nombre ya existía (casi imposible); cualquier otro error se propaga
      if (i >= 4 || !/already exists/i.test(e?.message || "")) throw e;
    }
  }
  await del(Array.from({ length: total }, (_, n) => pedazo(n)));
  return Response.json({ url: `${new URL(req.url).origin}/${nombre}` });
}

import { put } from "@vercel/blob";
import { randomInt, timingSafeEqual, createHash } from "node:crypto";

export const maxDuration = 60;

const MAX = 25 * 1024 * 1024;
// Solo se descargan imágenes que vengan de Discord
const HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);

const ALFABETO = "abcdefghijklmnopqrstuvwxyz0123456789";
const codigo = () => Array.from({ length: 8 }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");

function tipo(b) {
  const txt = (i, n) => String.fromCharCode(...b.slice(i, i + n));
  if (b[0] === 0x89 && txt(1, 3) === "PNG") return ["png", "image/png"];
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ["jpg", "image/jpeg"];
  if (txt(0, 4) === "GIF8") return ["gif", "image/gif"];
  if (txt(0, 4) === "RIFF" && txt(8, 4) === "WEBP") return ["webp", "image/webp"];
  return null;
}

const error = (mensaje, status = 400) => Response.json({ error: mensaje }, { status });

// Compara la clave del encabezado con BOT_KEY (por hash, para que tengan el mismo largo)
function claveValida(req, clave) {
  const dada = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const a = createHash("sha256").update(dada).digest();
  const b = createHash("sha256").update(clave).digest();
  return timingSafeEqual(a, b);
}

// Lee el cuerpo sin pasarse del límite
async function leer(body, max) {
  const partes = [];
  let total = 0;
  for await (const p of body) {
    total += p.length;
    if (total > max) return null;
    partes.push(p);
  }
  return Buffer.concat(partes);
}

export async function POST(req) {
  const clave = process.env.BOT_KEY || "";
  if (clave.length < 16) return error("Bot no configurado", 503);
  if (!claveValida(req, clave)) return error("No autorizado", 401);

  let url;
  try {
    url = new URL((await req.json()).url);
  } catch {
    return error("Falta la url de la imagen");
  }
  if (url.protocol !== "https:" || !HOSTS.has(url.hostname)) return error("Solo imágenes de Discord");

  let r;
  try {
    r = await fetch(url, { redirect: "error" });
  } catch {
    return error("No pude descargar la imagen", 502);
  }
  if (!r.ok || !r.body) return error("No pude descargar la imagen", 502);
  if (Number(r.headers.get("content-length") || 0) > MAX) return error("Imagen muy grande (máx. 25 MB)", 413);

  const archivo = await leer(r.body, MAX);
  if (!archivo) return error("Imagen muy grande (máx. 25 MB)", 413);
  const t = tipo(archivo.subarray(0, 16));
  if (!t) return error("Solo imágenes (png, jpg, gif, webp)", 415);

  let nombre;
  for (let i = 0; ; i++) {
    nombre = `${codigo()}.${t[0]}`;
    try {
      await put(`f/${nombre}`, archivo, { access: "public", contentType: t[1], allowOverwrite: false });
      break;
    } catch (e) {
      if (i >= 4 || !/already exists/i.test(e?.message || "")) throw e;
    }
  }
  return Response.json({ url: `${new URL(req.url).origin}/${nombre}` });
}

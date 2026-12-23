import type { Config, Context } from "@netlify/edge-functions";

// Portão de PIN da equipe Purific. O PIN fica na variável TEC_PIN do Netlify;
// trocar o PIN (e fazer novo deploy) pede o PIN de novo em todos os aparelhos.
const COOKIE = "purific_pin";
const DIAS = 30;
const NOME = "Purific · Manutenção";

async function assinatura(pin: string): Promise<string> {
  const dados = new TextEncoder().encode("purific-pin:" + pin);
  const hash = await crypto.subtle.digest("SHA-256", dados);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

// Só aceita voltar para um caminho deste mesmo site.
function caminhoSeguro(v: string): string {
  return v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/__pin/") ? v : "/";
}

function telaPin(volta: string, erro = "", status = 401): Response {
  const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${NOME}</title><meta name="theme-color" content="#1a56db">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;min-height:100vh;
 background:linear-gradient(135deg,#1a56db,#1241a8);display:grid;place-items:center;padding:16px;color:#111827}
.card{background:#fff;border-radius:20px;padding:32px 24px;width:100%;max-width:360px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.25)}
.logo{width:64px;height:64px;border-radius:16px;margin:0 auto}
h1{font-size:20px;margin:14px 0 4px}
p{font-size:14px;color:#6b7280}
input{width:100%;margin:24px 0 12px;padding:14px;font-size:32px;letter-spacing:14px;text-align:center;
 border:2px solid #e5e7eb;border-radius:14px;outline:none}
input:focus{border-color:#1a56db}
button{width:100%;padding:16px;font-size:17px;font-weight:600;color:#fff;background:#1a56db;border:0;border-radius:14px;cursor:pointer}
button:active{background:#1241a8}
.erro{color:#dc2626;font-size:14px;font-weight:600;min-height:20px}
</style></head><body>
<form class="card" method="POST" action="/__pin/entrar">
  <svg class="logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1a56db"/><path d="M32 12c-8 11-14 18-14 26a14 14 0 0 0 28 0c0-8-6-15-14-26z" fill="#fff"/><path d="M26 39a6 6 0 0 0 6 6" stroke="#1a56db" stroke-width="3" fill="none" stroke-linecap="round"/></svg>
  <h1>${NOME}</h1>
  <p>Digite o PIN para acessar.</p>
  <input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="8" autofocus required aria-label="PIN">
  <input type="hidden" name="volta" value="${esc(volta)}">
  <div class="erro">${erro}</div>
  <button type="submit">Entrar</button>
</form>
</body></html>`;
  return new Response(html, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

export default async (req: Request, context: Context) => {
  const url = new URL(req.url);
  const volta = caminhoSeguro(url.pathname + url.search);
  const pin = Netlify.env.get("TEC_PIN");
  if (!pin) return telaPin(volta, "PIN ainda não configurado. Fale com o escritório.", 503);
  const esperado = await assinatura(pin);

  if (url.pathname === "/__pin/sair") {
    context.cookies.delete({ name: COOKIE, path: "/" });
    return Response.redirect(new URL("/", req.url), 303);
  }

  if (url.pathname === "/__pin/entrar") {
    if (req.method !== "POST") return Response.redirect(new URL("/", req.url), 303);
    const form = await req.formData();
    const digitado = String(form.get("pin") ?? "").trim();
    const destino = caminhoSeguro(String(form.get("volta") ?? "/"));
    if (digitado !== pin) {
      // Atraso para dificultar tentativas em sequência.
      await new Promise((r) => setTimeout(r, 1500));
      return telaPin(destino, "PIN incorreto. Tente de novo.");
    }
    context.cookies.set({
      name: COOKIE, value: esperado, path: "/", httpOnly: true, secure: true,
      sameSite: "Lax", expires: new Date(Date.now() + DIAS * 864e5),
    });
    return Response.redirect(new URL(destino, req.url), 303);
  }

  if (context.cookies.get(COOKIE) === esperado) return;
  return telaPin(volta);
};

export const config: Config = {
  path: "/*",
  excludedPath: [
    // Página aberta pelos clientes no botão "Falar com um Consultor" do WhatsApp.
    "/consultor", "/consultor/*",
    // O celular baixa o manifesto sem cookie ao instalar o app de campo.
    "/campo/manifest.webmanifest",
  ],
};

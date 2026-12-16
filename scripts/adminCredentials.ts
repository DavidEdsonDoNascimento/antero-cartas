/**
 * Gera as credenciais do painel administrativo, LOCALMENTE (docs/0012).
 *
 *   pnpm admin:credentials                      # e-mail + senha
 *   pnpm admin:credentials --password-only      # troca só a senha
 *   pnpm admin:credentials --email voce@exemplo.com
 *
 * - O e-mail identifica a conta única; sai normalizado (minúsculas).
 * - A senha é digitada sem eco, duas vezes, e nunca é gravada nem impressa:
 *   sai só o hash scrypt, para `ADMIN_PASSWORD_HASH`. Mínimo de 16 caracteres.
 * - Nada é escrito em arquivo, enviado pela rede ou registrado em log: as
 *   linhas saem só neste terminal. Não as cole em chat, issue ou commit.
 *
 * Sem terminal interativo (CI, pipe), use `--email` e `--password-stdin`.
 *
 * Imports relativos de propósito (sem `@/`): roda com `tsx`, fora do Next.
 */
import { parseArgs } from "node:util";
import {
  MAX_ADMIN_PASSWORD_LENGTH,
  MIN_ADMIN_PASSWORD_LENGTH,
  hashAdminPassword,
  parseAdminPasswordHash,
  verifyAdminPassword,
} from "../src/server/admin/password";

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    "password-only": { type: "boolean", default: false },
    "password-stdin": { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

/** Mesmo critério de `normalizeAdminEmail` (src/server/admin/config.ts). */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Instruções vão para stderr; as linhas de ambiente, para stdout. */
const info = (line = "") => process.stderr.write(`${line}\n`);

function fail(message: string): never {
  info(`\n✗ ${message}`);
  process.exit(1);
}

/** Lê uma linha do terminal sem ecoar o que é digitado. */
function promptHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) fail("Sem terminal interativo: use --password-stdin.");
  process.stderr.write(question);
  return new Promise((resolve) => {
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n" || char === "\u0004") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stderr.write("\n");
          resolve(value);
          return;
        }
        if (char === "\u0003") {
          stdin.setRawMode(false);
          process.stderr.write("\n");
          process.exit(130);
        }
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else value += char;
      }
    };
    stdin.on("data", onData);
  });
}

/** Linha visível (para o e-mail). */
async function promptVisible(question: string): Promise<string> {
  if (!process.stdin.isTTY) fail("Sem terminal interativo: use --email.");
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
}

async function askEmail(): Promise<string> {
  const email = (values.email ?? (await promptVisible("E-mail da conta administrativa: "))).trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) fail("E-mail inválido.");
  return email;
}

async function askPassword(): Promise<string> {
  const password = values["password-stdin"] ? await readStdin() : await promptHidden("Nova senha administrativa: ");
  if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    fail(`A senha precisa de pelo menos ${MIN_ADMIN_PASSWORD_LENGTH} caracteres (use uma frase-senha ou um gerenciador).`);
  }
  if (password.length > MAX_ADMIN_PASSWORD_LENGTH) fail(`A senha pode ter no máximo ${MAX_ADMIN_PASSWORD_LENGTH} caracteres.`);
  if (password.trim() !== password) fail("A senha não pode começar nem terminar com espaço.");
  if (!values["password-stdin"] && (await promptHidden("Repita a senha: ")) !== password) {
    fail("As senhas não conferem.");
  }
  return password;
}

async function main() {
  if (values.help) {
    info("Uso: pnpm admin:credentials [--email <e-mail>] [--password-only] [--password-stdin]");
    return;
  }
  const lines: string[] = [];

  if (!values["password-only"]) lines.push(`ADMIN_LOGIN_EMAIL=${await askEmail()}`);

  const password = await askPassword();
  info("Calculando o hash (scrypt)…");
  const hash = await hashAdminPassword(password);
  const parsed = parseAdminPasswordHash(hash);
  if (!parsed || !(await verifyAdminPassword(password, parsed))) fail("Falha ao conferir o hash gerado.");
  lines.push(`ADMIN_PASSWORD_HASH=${hash}`);

  info("\nCopie as linhas abaixo para o ambiente do servidor (.env.local ou Coolify, só runtime).");
  info("A senha não aparece aqui nem fica gravada: guarde-a no seu gerenciador de senhas.");
  info("Não cole estas linhas em chat, issue, commit ou log.\n");
  process.stdout.write(`${lines.join("\n")}\n`);
  info("\nAo trocar o e-mail ou a senha no servidor, todas as sessões administrativas abertas se encerram.");
}

main().catch((err) => {
  info(`\n✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});

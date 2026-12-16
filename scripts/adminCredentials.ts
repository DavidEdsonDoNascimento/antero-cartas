/**
 * Gera as credenciais do painel administrativo, LOCALMENTE (docs/0012).
 *
 *   pnpm admin:credentials                  # senha + segredo TOTP
 *   pnpm admin:credentials --password-only  # troca só a senha
 *   pnpm admin:credentials --totp-only      # troca só o autenticador
 *
 * - A senha é digitada sem eco, duas vezes, e nunca é gravada: sai só o hash
 *   scrypt, para `ADMIN_PASSWORD_HASH`. Mínimo de 16 caracteres.
 * - O segredo TOTP é sorteado aqui (160 bits) e mostrado como QR Code no
 *   terminal, para o aplicativo autenticador, e como texto, para
 *   `ADMIN_TOTP_SECRET`.
 * - Nada é escrito em arquivo, enviado pela rede ou registrado em log: as
 *   linhas saem só neste terminal. Não as cole em chat, issue ou commit.
 *
 * Sem terminal interativo (CI, pipe), use `--password-stdin` e envie a senha
 * pela entrada padrão.
 *
 * Imports relativos de propósito (sem `@/`): roda com `tsx`, fora do Next.
 */
import { parseArgs } from "node:util";
import QRCode from "qrcode";
import {
  MAX_ADMIN_PASSWORD_LENGTH,
  MIN_ADMIN_PASSWORD_LENGTH,
  hashAdminPassword,
  parseAdminPasswordHash,
  verifyAdminPassword,
} from "../src/server/admin/password";
import { buildOtpAuthUri, generateTotpSecret, matchTotpStep, parseTotpSecret } from "../src/server/admin/totp";

const { values } = parseArgs({
  options: {
    "password-only": { type: "boolean", default: false },
    "totp-only": { type: "boolean", default: false },
    "password-stdin": { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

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

/** Linha visível (para o código de confirmação do autenticador). */
async function promptVisible(question: string): Promise<string> {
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
    info("Uso: pnpm admin:credentials [--password-only | --totp-only] [--password-stdin]");
    return;
  }
  if (values["password-only"] && values["totp-only"]) fail("Use só uma de --password-only e --totp-only.");
  const wantPassword = !values["totp-only"];
  const wantTotp = !values["password-only"];
  const lines: string[] = [];

  if (wantPassword) {
    const password = await askPassword();
    info("Calculando o hash (scrypt)…");
    const hash = await hashAdminPassword(password);
    const parsed = parseAdminPasswordHash(hash);
    if (!parsed || !(await verifyAdminPassword(password, parsed))) fail("Falha ao conferir o hash gerado.");
    lines.push(`ADMIN_PASSWORD_HASH=${hash}`);
  }

  if (wantTotp) {
    const base32 = generateTotpSecret();
    const secret = parseTotpSecret(base32)!;
    const uri = buildOtpAuthUri(secret);
    info("\nEscaneie no aplicativo autenticador (Google Authenticator, 1Password, Aegis…):\n");
    info(await QRCode.toString(uri, { type: "terminal", small: true, errorCorrectionLevel: "M" }));
    info(`Sem câmera? Cadastre manualmente — conta "Antero Cartas (admin)", tipo por tempo, chave:\n  ${base32}\n`);

    if (process.stdin.isTTY) {
      const code = await promptVisible("Digite o código que o aplicativo mostra agora (Enter para pular): ");
      if (code) {
        if (matchTotpStep(secret, code.replace(/\s+/g, ""), Date.now()) === null) {
          fail("Código não confere. Confira o relógio do celular e rode o comando de novo.");
        }
        info("✓ Autenticador configurado corretamente.");
      }
    }
    lines.push(`ADMIN_TOTP_SECRET=${base32}`);
  }

  info("\nCopie as linhas abaixo para o ambiente do servidor (.env.local ou painel da hospedagem).");
  info("Não as cole em chat, issue, commit ou log. Fechar este terminal as descarta.\n");
  process.stdout.write(`${lines.join("\n")}\n`);
  info("\nAo trocar qualquer uma delas no servidor, todas as sessões administrativas abertas se encerram.");
}

main().catch((err) => {
  info(`\n✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});

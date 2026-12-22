/**
 * Test-only local SMTP capture server.
 * Runs on 127.0.0.1:2526 and appends each received message to a JSONL file:
 *   { "from": "...", "to": ["<...>"], "raw": "<MIME message>" }
 *
 * Usage:
 *   SMTP_SINK_PORT=2526 SMTP_SINK_FILE=/tmp/zia-smtp-capture.jsonl \
 *     node scripts/smtp-capture.mjs
 */
import net from "node:net";
import fs from "node:fs";

const port = Number(process.env.SMTP_SINK_PORT || 2526);
const outFile = process.env.SMTP_SINK_FILE || "/tmp/zia-smtp-capture.jsonl";
fs.writeFileSync(outFile, "");

const server = net.createServer((socket) => {
  let buffer = "";
  let inData = false;
  let data = "";
  let from = "";
  let recipients = [];

  const reply = (line) => socket.write(`${line}\r\n`);
  reply("220 localhost ESMTP capture");

  socket.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    for (;;) {
      if (inData) {
        const end = buffer.indexOf("\r\n.\r\n");
        if (end === -1) break;
        data += buffer.slice(0, end);
        buffer = buffer.slice(end + 5);
        inData = false;
        fs.appendFileSync(outFile, JSON.stringify({ from, to: recipients, raw: data }) + "\n");
        data = "";
        from = "";
        recipients = [];
        reply("250 2.0.0 OK");
      } else {
        const idx = buffer.indexOf("\r\n");
        if (idx === -1) break;
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const cmd = line.toUpperCase();
        if (cmd.startsWith("EHLO") || cmd.startsWith("HELO")) {
          reply("250-localhost");
          reply("250 PIPELINING");
        } else if (cmd.startsWith("MAIL FROM:")) {
          from = line.slice(10).trim();
          reply("250 OK");
        } else if (cmd.startsWith("RCPT TO:")) {
          recipients.push(line.slice(8).trim());
          reply("250 OK");
        } else if (cmd === "DATA") {
          inData = true;
          reply("354 End data with <CR><LF>.<CR><LF>");
        } else if (cmd === "QUIT") {
          reply("221 Bye");
          socket.end();
        } else if (cmd === "RSET") {
          from = "";
          recipients = [];
          reply("250 OK");
        } else {
          reply("250 OK");
        }
      }
    }
  });

  socket.on("error", () => {});
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[smtp-capture] listening on 127.0.0.1:${port} -> ${outFile}`);
});

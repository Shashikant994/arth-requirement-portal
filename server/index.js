import "dotenv/config";
import nodemailer from "nodemailer";
import { createApp } from "./app.js";
import { createStore } from "./store.js";
import { generateQuestions } from "./gemini.js";
process.umask(0o077);
const emailConfigured = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"].every(
  (key) => !!process.env[key],
);
const transport = emailConfigured
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      requireTLS: true,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 25000,
      disableFileAccess: true,
      disableUrlAccess: true,
      logger: false,
      debug: false,
    })
  : null;
const store = createStore(process.env.DATA_PATH || ".data/submissions.sqlite");
const app = createApp({
  store,
  sendMail: transport ? (mail) => transport.sendMail(mail) : null,
  generateQuestions: process.env.GEMINI_API_KEY
    ? (context) => generateQuestions(context)
    : null,
});
const server = app.listen(Number(process.env.PORT || 3000), "0.0.0.0", () => {
  console.log(
    `Arth portal listening on port ${process.env.PORT || 3000}. Email ${emailConfigured ? "configured" : "not configured"}; Gemini ${process.env.GEMINI_API_KEY ? "configured" : "not configured"}.`,
  );
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    server.close(() => {
      transport?.close();
      store.close();
      process.exit(0);
    }),
  );

import { serve } from "@hono/node-server";
import { createApiApp } from "./app.js";
import { createDatabase } from "./db/database.js";

const PORT = Number(process.env.API_PORT ?? process.env.PORT ?? 3001);
const db = createDatabase(process.env.DB_PATH);
const app = createApiApp(db);

serve(
  {
    fetch: app.fetch,
    port: PORT,
  },
  (info) => {
    console.log(`[san-saga/api] listening on http://localhost:${info.port}`);
  }
);

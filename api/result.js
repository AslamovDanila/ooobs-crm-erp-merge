import { buildResult } from "../lib/aggregate.js";

// Vercel serverless entrypoint: GET /result (see vercel.json rewrite).
export default async function handler(_req, res) {
  try {
    const result = await buildResult();
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.status(200).send(JSON.stringify(result));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
}

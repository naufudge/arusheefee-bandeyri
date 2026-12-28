#!/usr/bin/env node
/**
 * Makes the Teams app package to upload in the Teams admin center.
 *
 *   node teams-app/build.mjs <bot-id> <website> <privacy statement> <terms of use>
 *
 * The addresses must be public https pages. Nothing here is secret: the bot's
 * client secret goes in the server's .env, never in the package.
 */
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

const [botId = "", ...urls] = process.argv.slice(2);
const isHttps = (value) => {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};
if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(botId) || urls.length !== 3 || !urls.every(isHttps)) {
  console.error("Usage: node teams-app/build.mjs <bot-id> <website> <privacy statement> <terms of use>");
  console.error("The bot ID looks like 00000000-0000-0000-0000-000000000000, and the addresses start with https://.");
  process.exit(1);
}

const file = (name) => fileURLToPath(new URL(name, import.meta.url));
const values = { BOT_ID: botId, WEBSITE_URL: urls[0], PRIVACY_URL: urls[1], TERMS_URL: urls[2] };
const manifest = (await readFile(file("manifest.json"), "utf8")).replace(/\{\{(\w+)\}\}/g, (_, key) => JSON.stringify(values[key]).slice(1, -1));

const zip = new JSZip();
zip.file("manifest.json", JSON.stringify(JSON.parse(manifest), null, 2));
for (const icon of ["color.png", "outline.png"]) zip.file(icon, await readFile(file(icon)));
await writeFile(file("arusheefee-bandeyri-teams.zip"), await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
console.log("Made teams-app/arusheefee-bandeyri-teams.zip");

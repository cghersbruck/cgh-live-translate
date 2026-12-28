import { strict as assert } from "node:assert";
import { once } from "node:events";
import * as nodeModule from "node:module";
import type { AddressInfo } from "node:net";
import { afterEach, test } from "node:test";
import WebSocket, { WebSocketServer } from "ws";

// Die Bridge laeuft unveraendert gegen einen lokalen Gemini-Ersatz. LiveKit ist
// durch einen Raum ohne Netz ersetzt, der die Audioframes und Untertitel sammelt.
const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
await once(server, "listening");
const adresse = () => `ws://127.0.0.1:${(server.address() as AddressInfo).port}/`;
const raum = { frames: [] as { pegel: number; zeit: number }[], texte: [] as { segmentId: string; text: string }[] };
Object.assign(globalThis, { __bridgeTest: { raum, adresse } });

const modul = (quelle: string) => `data:text/javascript,${encodeURIComponent(quelle)}`;
const ersatz: Record<string, string> = {
  "@livekit/rtc-node": modul(`
    const { raum } = globalThis.__bridgeTest;
    export class Room {
      remoteParticipants = new Map([["h", { identity: "h", attributes: { language: "en" } }]]);
      localParticipant = {
        trackPublications: new Map(), publishTrack: async () => {},
        publishData: async (d) => { raum.texte.push(JSON.parse(new TextDecoder().decode(d))); },
      };
      on() {} async connect() {} async disconnect() {}
    }
    export class AudioSource { async captureFrame(f) { raum.frames.push({ pegel: f.data[0], zeit: Date.now() }); } }
    export class AudioFrame { constructor(data) { this.data = data; } }
    export const LocalAudioTrack = { createAudioTrack: () => ({}) };
    export class TrackPublishOptions {} export class AudioStream {}
    export class RemoteTrackPublication {} export class RemoteParticipant {} export class RemoteAudioTrack {}
    export const RoomEvent = {}, TrackSource = {}, TrackKind = {};`),
  ws: modul(`
    import WS from ${JSON.stringify(import.meta.resolve("ws"))};
    export default class extends WS { constructor(_, o) { super(globalThis.__bridgeTest.adresse(), o); } }`),
};
type Aufloesen = (s: string, k: { parentURL?: string }, weiter: (s: string, k: object) => object) => object;
(nodeModule as unknown as { registerHooks(h: { resolve: Aufloesen }): void }).registerHooks({
  resolve(name, kontext, weiter) {
    if (kontext.parentURL?.endsWith("/translation-bridge.ts")) {
      if (ersatz[name]) return { url: ersatz[name], shortCircuit: true };
      if (name.startsWith("./")) return weiter(`${name}.ts`, kontext);
    }
    return weiter(name, kontext);
  },
});
const pfad = "./translation-bridge.ts";
const { TranslationBridge } = (await import(pfad)) as typeof import("./translation-bridge");

const warten = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function bis(bedingung: () => boolean, ms = 3000) {
  const ende = Date.now() + ms;
  while (!bedingung()) {
    assert.ok(Date.now() < ende, `nicht eingetreten: ${bedingung}`);
    await warten(10);
  }
}

/** Verhalten je Verbindung. Session n antwortet mit Pegel n * 1000 und Text "n ". */
interface Verhalten { setupMs?: number; stummMs?: number; ablehnen?: [number, string] }
interface Verbindung { ws: WebSocket; handle?: string; eingang: number }
let verbindungen: Verbindung[] = [];
let plan: Verhalten[] = [];
server.on("connection", (ws) => {
  const v: Verbindung = { ws, eingang: 0 };
  const nr = verbindungen.push(v);
  const { setupMs = 20, stummMs = 0, ablehnen } = plan[nr - 1] ?? {};
  const audio = (pegel: number) => Buffer.from(new Int16Array(2400).fill(pegel).buffer).toString("base64");
  let erster = 0;
  ws.on("message", (roh) => {
    const m = JSON.parse(roh.toString());
    if (m.setup) {
      v.handle = m.setup.sessionResumption.handle;
      if (ablehnen) return ws.close(...ablehnen);
      setTimeout(() => {
        ws.send('{"setupComplete":{}}');
        ws.send(JSON.stringify({ sessionResumptionUpdate: { resumable: true, newHandle: `handle-${nr}` } }));
      }, setupMs);
      return;
    }
    v.eingang++;
    erster ||= Date.now();
    const laut = Date.now() - erster >= stummMs;
    ws.send(JSON.stringify({ serverContent: {
      modelTurn: { parts: [{ inlineData: { data: audio(laut ? nr * 1000 : 0) } }] },
      outputTranscription: { text: `${nr} ` },
    } }));
  });
});

type Innen = {
  subscribeToOrganizer(): Promise<void>;
  sendAudioToGemini(f: { data: Int16Array }): void;
  organizerTrack: { muted: boolean };
  pausiertSeit: number;
  resumptionHandle: string | null;
};
let aufraeumen: (() => Promise<void>) | undefined;
async function starten(verhalten: Verhalten[]) {
  verbindungen = [];
  plan = verhalten;
  raum.frames = [];
  raum.texte = [];
  const bridge = new TranslationBridge("s", "en", "organizer", {
    geminiApiKey: "k", livekitUrl: "", livekitApiKey: "k", livekitApiSecret: "s",
  });
  const innen = bridge as unknown as Innen;
  innen.subscribeToOrganizer = async () => {};
  innen.organizerTrack = { muted: false };
  await bridge.start();
  const takt = setInterval(() => innen.sendAudioToGemini({ data: new Int16Array(4800).fill(2000) }), 20);
  aufraeumen = async () => { clearInterval(takt); await bridge.stop(); };
  await bis(() => raum.frames.length > 5);
  return { bridge, innen };
}
const goAway = (nr: number, timeLeft?: string) =>
  verbindungen[nr - 1].ws.send(JSON.stringify({ goAway: { timeLeft } }));
const offen = () => verbindungen.flatMap((v, i) => (v.ws.readyState === WebSocket.OPEN ? [i + 1] : []));
const zuHoeren = (nr: number) => raum.frames.at(-1)?.pegel === nr * 1000;
const laengstePause = () => {
  const z = raum.frames.filter((f) => f.pegel > 0).map((f) => f.zeit);
  return Math.max(...z.slice(1).map((t, i) => t - z[i]));
};

for (const stufe of ["log", "warn", "error"] as const) console[stufe] = () => {};
afterEach(() => aufraeumen?.());

test("goAway: die alte Session spricht, bis die neue hoerbar ist", async () => {
  const { bridge, innen } = await starten([{}, { stummMs: 600 }]);
  goAway(1, "50s");
  await bis(() => zuHoeren(2));
  await bis(() => offen().join() === "2");
  await warten(200);

  assert.ok(laengstePause() < 400, `Pause ${laengstePause()} ms`);
  const folge = raum.frames.map((f) => f.pegel);
  assert.deepEqual(folge, [...folge].sort((a, b) => a - b), "Ausgaben gemischt oder Stille der neuen im Raum");
  assert.equal(verbindungen[1].handle, "handle-1");
  assert.equal(innen.resumptionHandle, "handle-2");
  // Untertitel: jeder Abschnitt stammt aus genau einer Session.
  const abschnitte = Map.groupBy(raum.texte, (t) => t.segmentId);
  assert.equal(abschnitte.size, 2);
  for (const teile of abschnitte.values()) assert.equal(new Set(teile.flatMap((t) => t.text.trim().split(" "))).size, 1);
  // Kosten: Was an beide Sessions geht und von beiden kommt, wird doppelt berechnet.
  await aufraeumen!();
  const { eingabeSek, ausgabeSek } = bridge.verbrauch;
  const gesendet = verbindungen[0].eingang + verbindungen[1].eingang;
  assert.ok(Math.abs(eingabeSek / 0.1 - gesendet) <= 2, `${eingabeSek / 0.1} gezaehlt, ${gesendet} gesendet`);
  assert.ok(Math.abs(ausgabeSek / 0.1 - gesendet) <= 4, `${ausgabeSek / 0.1} gezaehlt, ${gesendet} empfangen`);
});

test("goAway: bleibt die neue Session stumm, wird vor Fristende gewechselt", async () => {
  await starten([{}, { stummMs: 60_000 }]);
  goAway(1, "5.8s");
  await warten(500);
  assert.ok(zuHoeren(1));
  assert.deepEqual(offen(), [1, 2]);
  await bis(() => offen().join() === "2");
});

test("goAway: abgelehnter Handle - die alte Session laeuft weiter, der dritte Versuch ist frisch", async () => {
  const nein: Verhalten = { ablehnen: [1008, "duplicate session"] };
  await starten([{}, nein, nein, { stummMs: 100 }]);
  goAway(1, "50s");
  await bis(() => verbindungen.length === 3);
  // Die alte Session meldet weiter Handles; sie duerfen den verworfenen nicht ersetzen.
  verbindungen[0].ws.send('{"sessionResumptionUpdate":{"resumable":true,"newHandle":"handle-1b"}}');
  await bis(() => zuHoeren(4), 5000);
  assert.deepEqual(verbindungen.map((v) => v.handle), [undefined, "handle-1", "handle-1", undefined]);
  assert.ok(laengstePause() < 400, `Pause ${laengstePause()} ms`);
});

test("goAway: endgueltige Ablehnung meldet die Stoerung, die alte Session spricht weiter", async () => {
  const { bridge } = await starten([{}, { ablehnen: [1011, "credits depleted"] }]);
  goAway(1, "50s");
  await bis(() => bridge.gesundheit === "gestoert");
  const vorher = raum.frames.length;
  await warten(200);
  assert.ok(raum.frames.length > vorher + 3);
  verbindungen[0].ws.terminate();
  await warten(100);
  assert.equal(bridge.gesundheit, "gestoert");
  assert.equal(verbindungen.length, 2, "kein Sofortversuch waehrend der Stoerung");
});

test("Ueberlappung: bricht die neue Session ab, bleibt die alte und es wird wiederholt", async () => {
  await starten([{}, { stummMs: 60_000 }, {}]);
  goAway(1, "50s");
  await bis(() => verbindungen[1]?.eingang > 2);
  verbindungen[1].ws.terminate();
  await bis(() => zuHoeren(3));
  assert.ok(laengstePause() < 400, `Pause ${laengstePause()} ms`);
});

test("Ueberlappung: brechen beide ab, uebernimmt erst die neue, dann eine dritte", async () => {
  await starten([{}, { stummMs: 60_000 }, {}]);
  goAway(1, "50s");
  await bis(() => verbindungen[1]?.eingang > 2);
  verbindungen[0].ws.terminate();
  await warten(100);
  assert.deepEqual(offen(), [2]);
  verbindungen[1].ws.terminate();
  await bis(() => zuHoeren(3));
  assert.equal(verbindungen[2].handle, "handle-2");
});

test("Ueberlappung: zweites goAway von der alten oder der neuen Session", async () => {
  await starten([{}, { stummMs: 60_000 }, {}]);
  goAway(1, "50s");
  await bis(() => verbindungen[1]?.eingang > 2);
  goAway(1, "40s");
  await warten(100);
  assert.equal(verbindungen.length, 2);
  goAway(2, "50s");
  await bis(() => zuHoeren(3));
  await bis(() => offen().join() === "3");
});

for (const [phase, verhalten] of [["Aufbau", { setupMs: 300 }], ["Ueberlappung", { stummMs: 60_000 }]] as const) {
  test(`Stopp und Pause waehrend ${phase} lassen keine Verbindung offen`, async () => {
    const bereit = () => (phase === "Aufbau" ? verbindungen.length === 2 : verbindungen[1]?.eingang > 2);
    const { bridge } = await starten([{}, verhalten]);
    goAway(1, "5.7s");
    await bis(bereit);
    await bridge.stop();
    await warten(900);
    assert.deepEqual(offen(), []);
    await aufraeumen!();

    const { innen } = await starten([{}, verhalten, {}]);
    goAway(1, "5.7s");
    await bis(bereit);
    innen.organizerTrack.muted = true;
    innen.pausiertSeit = Date.now() - 60_000;
    await warten(150);
    assert.deepEqual(offen(), []);
    await warten(750);
    assert.equal(verbindungen.length, 2);
    innen.organizerTrack.muted = false;
    await bis(() => zuHoeren(3));
  });
}

test("harter Abbruch: die neue Session uebernimmt sofort nach dem Setup", async () => {
  await starten([{}, { stummMs: 400 }]);
  verbindungen[0].ws.terminate();
  await bis(() => raum.frames.at(-1)?.pegel === 0);
  await bis(() => zuHoeren(2));
});

test("Testserver schliessen", () => {
  for (const ws of server.clients) ws.terminate();
  server.close();
});

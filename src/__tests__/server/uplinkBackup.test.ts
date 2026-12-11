// The repository backup behind getUplinkJson: served only when Uplink is unavailable.
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";

const ID = "aaccb304-7069-4d00-b50e-c12845d1a5d2";
const LIST = { id: "list-1", type: "list", slug: "skills", status: "published", parent_id: null, fields: null };

let dir: string;

function writeBackup(overrides: Record<string, unknown> = {}) {
  const files: Record<string, unknown> = {
    "manifest.json": { formatVersion: 1, dataAsOf: "2026-12-11T16:14:32.767Z", files: [] },
    "content.json": [LIST],
    "schemas.json": [],
    "media.json": [
      {
        id: ID,
        version: 3,
        is_private: false,
        url: "/uplink-backup/media/logo-aaccb304-v3.png",
        backup_path: "public/uplink-backup/media/logo-aaccb304-v3.png",
      },
    ],
    "documents.json": [],
    "settings.json": [],
    "business-info.json": null,
    "legal.json": null,
    "integrations.json": null,
    "theme.json": null,
    "seo.json": null,
    "agency.json": null,
    ...overrides,
  };
  for (const [name, value] of Object.entries(files)) writeFileSync(path.join(dir, name), JSON.stringify(value));
}

const respond = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

// The module reads UPLINK_BACKUP_DIR at load, so each test loads it fresh against its own folder.
function loadUplink() {
  let mod!: typeof import("@root/uplink");
  jest.isolateModules(() => {
    mod = require("@root/uplink");
  });
  return mod;
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "uplink-backup-"));
  process.env.UPLINK_API_KEY = "test-key";
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
  delete process.env.UPLINK_API_KEY;
});

async function read(fetchImpl: () => Promise<Response>, pathname = "/api/v1/content", params = { type: "list" }) {
  const uplink = loadUplink();
  jest.spyOn(global, "fetch").mockImplementation(fetchImpl);
  await uplink.loadUplinkBackup(dir);
  return uplink.getUplinkJson<{ data: unknown[] }>(pathname, { searchParams: params, noCache: true });
}

describe("getUplinkJson with a backup", () => {
  beforeEach(() => writeBackup());

  it("answers live while Uplink is up, and says the site reads through the fallback", async () => {
    const fetchMock = jest.fn(() => respond(200, { data: ["live"] }));
    const body = await read(fetchMock);
    expect(body.data).toEqual(["live"]);
    const headers = (fetchMock.mock.calls[0] as unknown as [URL, RequestInit])[1].headers as Record<string, string>;
    expect(headers["Uplink-Site-Kit"]).toBe("uplink=1; fallback=1");
  });

  it("serves the backup when Uplink can't be reached", async () => {
    const body = await read(() => Promise.reject(new Error("ECONNREFUSED")));
    expect(body.data).toEqual([expect.objectContaining({ slug: "skills" })]);
  });

  it("serves the backup on a 5xx and when switched Offline", async () => {
    expect((await read(() => respond(503, { error: "down" }))).data).toHaveLength(1);
    expect(
      (await read(() => respond(423, { error: "offline", code: "UPLINK_CLIENT_OFFLINE_BY_USER" }))).data,
    ).toHaveLength(1);
  });

  it("never hides a wrong key or a 404", async () => {
    await expect(read(() => respond(401, { error: "bad key" }))).rejects.toMatchObject({ kind: "config" });
    await expect(read(() => respond(404, { error: "gone" }))).rejects.toMatchObject({ kind: "not_found" });
  });

  it("throws the live error when the backup has nothing for that endpoint", async () => {
    await expect(read(() => respond(503, {}), "/api/v1/forms", {} as never)).rejects.toMatchObject({
      kind: "server",
    });
  });
});

describe("without a usable backup", () => {
  it("throws the live error when there is no backup yet", async () => {
    writeBackup({ "manifest.json": { formatVersion: 1, dataAsOf: null, files: [] } });
    await expect(read(() => respond(503, {}))).rejects.toMatchObject({ kind: "server" });
  });

  it("throws the live error when the backup's format is unknown", async () => {
    writeBackup({ "manifest.json": { formatVersion: 99, dataAsOf: "2026-12-11T00:00:00Z", files: [] } });
    await expect(read(() => respond(503, {}))).rejects.toMatchObject({ kind: "server" });
  });
});

describe("findBackupMediaFile", () => {
  beforeEach(() => writeBackup());

  it("finds the backed-up copy of exactly that version", async () => {
    const uplink = loadUplink();
    await uplink.loadUplinkBackup(dir);
    expect(await uplink.findBackupMediaFile(ID, 3)).toMatch(
      /public[\\/]uplink-backup[\\/]media[\\/]logo-aaccb304-v3\.png$/,
    );
    expect(await uplink.findBackupMediaFile(ID, 4)).toBeNull();
    expect(await uplink.findBackupMediaFile("00000000-0000-0000-0000-000000000000", 3)).toBeNull();
  });

  it("refuses a path outside the backup's media folder", async () => {
    writeBackup({
      "media.json": [{ id: ID, version: 3, is_private: false, backup_path: "public/uplink-backup/media/../../.env" }],
    });
    const uplink = loadUplink();
    await uplink.loadUplinkBackup(dir);
    expect(await uplink.findBackupMediaFile(ID, 3)).toBeNull();
  });
});

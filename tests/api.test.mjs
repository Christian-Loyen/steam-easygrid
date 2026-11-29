import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { applyFirstWorkingImage, fetchEncodedImage } from "../frontend/api.ts";
import { calls, gameIDOverrides, pluginConfig, searchCache, setDownload, setReadChunk, setRespond } from "./api-mocks.mjs";

globalThis.SteamClient = { Apps: {
    ClearCustomArtworkForApp: async () => {},
    SetCustomArtworkForApp: async (...args) => { calls.applied.push(args); },
} };

beforeEach(() => {
    for (const list of Object.values(calls)) list.length = 0;
    for (const key of Object.keys(searchCache)) delete searchCache[key];
    pluginConfig.prioritize_animated = true;
    pluginConfig.prioritize_authors = [];
    gameIDOverrides["123"] = 42;
    setDownload(() => 1);
    setReadChunk((index) => index === 0 ? "YWJj" : "");
});

test("cleans up and reports a chunk read failure instead of returning a partial image", async () => {
    setReadChunk((index) => {
        if (index === 0) return "YWJj";
        throw new Error("read failed");
    });
    await assert.rejects(fetchEncodedImage("art.png"), /read failed/);
    assert.deepEqual(calls.cleaned, ["download-1"]);
});

test("reports an authentication failure instead of treating it as missing artwork", async () => {
    delete gameIDOverrides["123"];
    setRespond(() => ({ http_status: 401 }));
    await assert.rejects(applyFirstWorkingImage(123, 0), /HTTP 401/);
    assert.equal(calls.applied.length, 0);
});

test("applies the first animated result without fetching subsequent pages or static results", async () => {
    setRespond(() => Array.from({ length: 50 }, (_, i) => ({ id: i, url: `${i}.png` })));
    assert.equal(await applyFirstWorkingImage(123, 0), true);
    assert.equal(calls.endpoints.length, 1);
    assert.match(calls.endpoints[0], /types=animated&page=0/);
    assert.deepEqual(calls.downloads, ["0.png"]);
    assert.equal(calls.applied.length, 1);
});

test("tries later pages when downloads fail, then falls back to static", async () => {
    setRespond((endpoint) => endpoint.includes("types=animated") && endpoint.endsWith("page=0")
        ? Array.from({ length: 50 }, (_, i) => ({ id: i, url: `bad${i}.png` }))
        : endpoint.includes("types=static") ? [{ id: 100, url: "good.png" }] : []);
    setDownload((url) => url === "good.png" ? 1 : 0);
    assert.equal(await applyFirstWorkingImage(123, 0), true);
    assert.equal(calls.endpoints.length, 3);
    assert.match(calls.endpoints[1], /types=animated&page=1/);
    assert.match(calls.endpoints[2], /types=static&page=0/);
    assert.equal(calls.downloads.at(-1), "good.png");
});

test("preserves global author priority across pages", async () => {
    pluginConfig.prioritize_authors = ["favorite"];
    setRespond((endpoint) => {
        if (endpoint.includes("types=static")) return [];
        return endpoint.endsWith("page=0")
            ? Array.from({ length: 50 }, (_, i) => ({ id: i, url: `${i}.png`, author: { name: "other" } }))
            : [{ id: 50, url: "favorite.png", author: { name: "favorite" } }];
    });
    assert.equal(await applyFirstWorkingImage(123, 0), true);
    assert.equal(calls.downloads[0], "favorite.png");
});

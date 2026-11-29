import { test } from "node:test";
import assert from "node:assert/strict";
import { observeNavigation } from "../frontend/navigation.ts";

test("renders the current route immediately and refreshes on navigation", () => {
    let path = "/library/home";
    let onFinished;
    const rendered = [];
    observeNavigation(
        { on: (event, callback) => { assert.equal(event, "finished-request"); onFinished = callback; } },
        () => path,
        async (current) => { rendered.push(current); },
    );
    assert.deepEqual(rendered, ["/library/home"]);
    path = "/library/collection/favorites";
    onFinished();
    assert.deepEqual(rendered, ["/library/home", "/library/collection/favorites"]);
});

test("waits for navigation if the initial route is unavailable", () => {
    let path;
    let onFinished;
    const rendered = [];
    observeNavigation(
        { on: (_, callback) => { onFinished = callback; } },
        () => path,
        async (current) => { rendered.push(current); },
    );
    assert.deepEqual(rendered, []);
    path = "/library/home";
    onFinished();
    assert.deepEqual(rendered, ["/library/home"]);
});

const config = { nsfw: "false", humor: "any", epilepsy: "any", mimes: "image/png", styles: "alternate", types: "static,animated" };

export const pluginConfig = {
    api_key: "test", disable_webp: false, prioritize_animated: true, prioritize_authors: [],
    grids_config: config, heroes_config: config, logos_config: config, wide_grids_config: config, icons_config: config,
};
export const gameIDOverrides = { "123": 42 };
export const searchCache = {};
export const imgTypeDict = ["grids", "heroes", "logos", "wide_grids", "icons"];
export const ICON_IMG_TYPE = 4;
export const calls = { endpoints: [], downloads: [], applied: [], states: [], cleaned: [] };
export let respond = () => [];
export let download = () => 1;
export let readChunk = (index) => index === 0 ? "YWJj" : "";
export function setRespond(fn) { respond = fn; }
export function setDownload(fn) { download = fn; }
export function setReadChunk(fn) { readChunk = fn; }
export async function call_api_backend({ b_endpoint }) {
    calls.endpoints.push(b_endpoint);
    const result = respond(b_endpoint);
    return JSON.stringify(Array.isArray(result) ? { success: true, data: result } : result);
}
export async function download_image({ a_img_url }) { calls.downloads.push(a_img_url); return download(a_img_url) ? "download-1" : ""; }
export async function get_image_chunk({ b_chunk_index }) { return readChunk(b_chunk_index); }
export async function cleanup_image({ a_download_id }) { calls.cleaned.push(a_download_id); }
export async function log_frontend() {}
export async function set_icon_from_url() { return ""; }
export async function get_icon_path() { return ""; }
export function refreshAppIconImages() {}
export function SetCustomizationState(...args) { calls.states.push(args); }
export function persistOverrides() {}

import { call_api_backend, download_image, get_image_chunk, cleanup_image, log_frontend, set_icon_from_url, get_icon_path } from "./backend";
import { refreshAppIconImages } from "./icon-refresh";
import { pluginConfig, gameIDOverrides, searchCache, imgTypeDict, ICON_IMG_TYPE, SetCustomizationState, persistOverrides, type ImageTypeSubConfig, type PluginConfig } from "./config";
import { pages } from "./pagination";

export async function fetchEncodedImage(imgURL: string): Promise<string | undefined> {
    const downloadId = unquoteBackendString(await download_image({ a_img_url: imgURL }));
    if (!downloadId) return undefined;

    try {
        const parts: string[] = [];
        let i = 0;
        while (true) {
            const rawChunk: string = await get_image_chunk({ a_download_id: downloadId, b_chunk_index: i });
            const chunk = rawChunk.replace("\"", "").replace("\"", "");
            if (!chunk) {
                break;
            }
            parts.push(chunk);
            i++;
        }
        return parts.join('') || undefined;
    } finally {
        await cleanup_image({ a_download_id: downloadId });
    }
}

export async function callAPI(endpoint: string, failOnError = false) {
    const apiAnswerStr = await call_api_backend({ a_bearer: pluginConfig.api_key, b_endpoint: endpoint });
    if (apiAnswerStr === "") {
        console.log("[steam-easygrid 4] Unsuccessful HTTP request");
        if (failOnError) throw new Error("SteamGridDB request failed; check the plugin logs");
        return undefined;
    }
    let apiAnswer;
    try {
        apiAnswer = JSON.parse(apiAnswerStr);
    } catch (e) {
        console.error("[steam-easygrid 4] Failed to parse API response:", e);
        if (failOnError) throw new Error("Invalid SteamGridDB response");
        return undefined;
    }
    if (!apiAnswer || typeof apiAnswer !== "object") {
        if (failOnError) throw new Error("Invalid SteamGridDB response");
        return undefined;
    } else if ("http_status" in apiAnswer) {
        console.log("[steam-easygrid 4] Unsuccessful API call - HTTP", apiAnswer["http_status"]);
        if (failOnError && apiAnswer["http_status"] !== 404) throw new Error(`SteamGridDB HTTP ${apiAnswer["http_status"]}`);
        return undefined;
    } else if(!("success" in apiAnswer)) {
        console.log("[steam-easygrid 4] Unsuccessful API call - Malformed answer");
        if (failOnError) throw new Error("Invalid SteamGridDB response");
        return undefined;
    } else if(!apiAnswer["success"]) {
        console.log("[steam-easygrid 4] Unsuccessful API call - success is false");
        if (failOnError) throw new Error("SteamGridDB request was unsuccessful");
        return undefined;
    } else {
        console.log("[steam-easygrid 4] Successful API call");
        return apiAnswer;
    }
}

export async function getSteamGridDBId(appId: number, failOnError = false): Promise<number | undefined> {
    if (appId.toString() in gameIDOverrides) {
        return gameIDOverrides[appId.toString()];
    }

    try {
        const gamesResponse = await callAPI(`games/steam/${appId}`, failOnError);
        if (gamesResponse) {
            gameIDOverrides[appId.toString()] = gamesResponse["data"]["id"];
            persistOverrides();
            return gamesResponse["data"]["id"];
        } else if (pluginConfig.display_name_fallback) {
            const currentApp = appStore.allApps.find((x: any) => x.appid === appId);
            if (!currentApp) return undefined;
            const searchResponse = await callAPI(`search/autocomplete/${encodeURIComponent(currentApp.display_name)}`, failOnError);
            if (searchResponse) {
                if (searchResponse["data"].length > 0) {
                    gameIDOverrides[appId.toString()] = searchResponse["data"][0]["id"];
                    persistOverrides();
                    return searchResponse["data"][0]["id"];
                }
            }
        }
        return undefined;
    } catch (e) {
        console.error("[steam-easygrid 4] Failed to get SteamGridDB ID:", e);
        if (failOnError) throw e;
        return undefined;
    }
}

async function* searchPages(appId: number, imgType: number, typesOverride: string | undefined, failOnError = false): AsyncGenerator<any[]> {
    const gameId = await getSteamGridDBId(appId, failOnError);
    if (gameId) {
        const imgTypeName = imgTypeDict[imgType];
        const imgSearchTypeName = imgType === 3 ? "grids" : imgTypeName;
        const usedConfig = (pluginConfig[`${imgTypeName}_config` as keyof PluginConfig] as ImageTypeSubConfig);
        let mimeList = usedConfig.mimes;
        if (pluginConfig.disable_webp) {
            mimeList = mimeList.replace("image/webp,", "").replace(",image/webp", "");
        }
        let qString = `nsfw=${usedConfig.nsfw}&humor=${usedConfig.humor}&epilepsy=${usedConfig.epilepsy}&mimes=${mimeList}&styles=${usedConfig.styles}`;
        if (typesOverride) {
            qString += `&types=${typesOverride}`;
        } else {
            qString += `&types=${usedConfig.types}`;
        }
        if ("dimensions" in usedConfig && usedConfig["dimensions"]) {
            qString += `&dimensions=${usedConfig.dimensions}`;
        }

        yield* pages(async (page) => {
            const searchResult = await callAPI(`${imgSearchTypeName}/game/${gameId}?${qString}&page=${page}`, failOnError);
            if (!searchResult || !Array.isArray(searchResult.data)) {
                if (failOnError) throw new Error(`SteamGridDB search failed for app ${appId}, ${imgTypeName}`);
                console.error("[steam-easygrid 4] Invalid or failed search response for", appId, imgTypeName);
                return [];
            }
            return searchResult.data;
        });
    }
}

export async function searchAllPages(appId: number, imgType: number, typesOverride: string | undefined) {
    const results: any[] = [];
    for await (const page of searchPages(appId, imgType, typesOverride)) results.push(...page);
    return results;
}

function orderSearchDataByAuthors(searchData: any[]): any[] {
    const priorityAuthors: string[] = pluginConfig.prioritize_authors;
    if (priorityAuthors.length > 0) {
        searchData.sort((a, b) => {
            const aIdx = priorityAuthors.findIndex(author => a.author?.name?.toLowerCase() === author.toLowerCase());
            const bIdx = priorityAuthors.findIndex(author => b.author?.name?.toLowerCase() === author.toLowerCase());
            const aRank = aIdx === -1 ? priorityAuthors.length : aIdx;
            const bRank = bIdx === -1 ? priorityAuthors.length : bIdx;
            return aRank - bRank;
        });
    }

    return searchData;
}

export async function getSearchData(appId: number, imgType: number) {
    if (!(appId.toString() in searchCache)) {
        searchCache[appId.toString()] = {};
    }

    if (imgTypeDict[imgType] in searchCache[appId.toString()]) {
        return searchCache[appId.toString()][imgTypeDict[imgType]];
    }

    let searchData: any[] = [];
    if (pluginConfig.prioritize_animated) {
        let searchDataAnimated = await searchAllPages(appId, imgType, "animated");
        for (let i = 0; i < searchDataAnimated.length; i++) {
            searchDataAnimated[i]["type"] = "animated";
        }

        searchDataAnimated = orderSearchDataByAuthors(searchDataAnimated);

        let searchDataStatic = await searchAllPages(appId, imgType, "static");
        for (let i = 0; i < searchDataStatic.length; i++) {
            searchDataStatic[i]["type"] = "static";
        }

        searchDataStatic = orderSearchDataByAuthors(searchDataStatic);

        searchData = searchDataAnimated.concat(searchDataStatic);
    } else {
        searchData = await searchAllPages(appId, imgType, undefined);
        const searchDataAnimated = await searchAllPages(appId, imgType, "animated");
        for (let i = 0; i < searchData.length; i++) {
            if (searchDataAnimated.find(x => x.id === searchData[i].id)) {
                searchData[i]["type"] = "animated";
            } else {
                searchData[i]["type"] = "static";
            }
        }

        searchData = orderSearchDataByAuthors(searchData);
    }
    searchCache[appId.toString()][imgTypeDict[imgType]] = searchData;
    return searchData;
}

export function getImageExtFromUrl(imgURL: string): 'jpg' | 'png' {
    return imgURL.endsWith(".jpg") || imgURL.endsWith(".jpeg") || imgURL.endsWith(".jfif") ? 'jpg' : 'png';
}

function getIconExtFromUrl(imgURL: string): string {
    const match = imgURL.match(/\.([A-Za-z0-9]+)(?:\?[^/]*)?$/);
    return match ? match[1].toLowerCase() : 'png';
}

export function unquoteBackendString(raw: unknown): string {
    const text = String(raw ?? "");
    return text.length >= 2 && text.startsWith("\"") && text.endsWith("\"") ? text.slice(1, -1) : text;
}

const SHORTCUT_APP_TYPE = 1073741824;

export function isShortcut(appId: number): boolean {
    return appStore.GetAppOverviewByAppID(appId)?.app_type === SHORTCUT_APP_TYPE;
}

async function applyShortcutIcon(appId: number) {
    if (!isShortcut(appId)) return;
    const path = unquoteBackendString(await get_icon_path({ a_appid: appId })).replace(/\\\\/g, "/");
    if (path) SteamClient.Apps.SetShortcutIcon(appId, path);
}

export function resetShortcutIcon(appId: number) {
    if (isShortcut(appId)) SteamClient.Apps.SetShortcutIcon(appId, "");
}

export async function applyIconFromUrlWithReason(appId: number, imgURL: string): Promise<string> {
    const downloadId = unquoteBackendString(await download_image({ a_img_url: imgURL }));
    if (!downloadId) return "the icon could not be downloaded";

    try {
        const reason = unquoteBackendString(await set_icon_from_url({ a_appid: appId, b_download_id: downloadId, c_extension: getIconExtFromUrl(imgURL) }));
        if (reason === "") {
            await applyShortcutIcon(appId);
            refreshAppIconImages(appId);
        }
        return reason;
    } finally {
        await cleanup_image({ a_download_id: downloadId });
    }
}

export async function applyIconFromUrl(appId: number, imgURL: string): Promise<boolean> {
    return (await applyIconFromUrlWithReason(appId, imgURL)) === "";
}

export async function applyFirstWorkingImage(appId: number, imgType: number): Promise<boolean> {
    const gameId = await getSteamGridDBId(appId, true);
    if (!gameId) return false;

    async function applyResults(searchResults: any[]): Promise<boolean> {
        for (const item of searchResults) {
            if (imgType === ICON_IMG_TYPE) {
                if (await applyIconFromUrl(appId, item.url)) {
                    SetCustomizationState(appId, imgType, true);
                    return true;
                }
                continue;
            }
            const imageData = await fetchEncodedImage(item.url);
            if (imageData) {
                await SteamClient.Apps.ClearCustomArtworkForApp(appId, imgType);
                await SteamClient.Apps.SetCustomArtworkForApp(appId, imageData, getImageExtFromUrl(item.url), imgType);
                SetCustomizationState(appId, imgType, true);
                return true;
            }
        }
        return false;
    }

    // Author priority needs the complete result set to preserve its global ordering.
    if (pluginConfig.prioritize_authors.length > 0) {
        return applyResults(await getSearchData(appId, imgType));
    }

    const cached = searchCache[appId.toString()]?.[imgTypeDict[imgType]];
    if (cached) return applyResults(cached);

    const types = pluginConfig.prioritize_animated ? ["animated", "static"] : [undefined];
    for (const type of types) {
        for await (const page of searchPages(appId, imgType, type, true)) {
            if (await applyResults(page)) return true;
        }
    }
    return false;
}

export async function getImageData(appId: number, imgType: number, imgNum: number) {
    await log_frontend({ msg: `getImageData appid=${appId} type=${imgType} index=${imgNum}` });
    const searchResults = await getSearchData(appId, imgType);
    await log_frontend({ msg: `image list length=${searchResults ? searchResults.length : null}` });
    if (searchResults && searchResults.length > imgNum) {
        const imgURL = searchResults[imgNum].url;
        await log_frontend({ msg: `requesting via backend url=${imgURL}` });
        const b64 = await fetchEncodedImage(imgURL);
        await log_frontend({ msg: `base64 length=${b64 ? b64.length : 'null'}` });
        return b64;
    }
    return undefined;
}

export async function getImageExt(appId: number, imgType: number, imgNum: number) {
    const searchResults = await getSearchData(appId, imgType);
    if (searchResults && searchResults.length > imgNum) {
        const imgURL = searchResults[imgNum].url;
        if(imgURL.endsWith(".jpg") || imgURL.endsWith(".jpeg") || imgURL.endsWith(".jfif")) {
            return 'jpg';
        } else {
            return 'png';
        }
    }
    return undefined;
}

export async function autoReplaceForApp(appid: number) {
    for (let j = 0; j < 5; j++) {
        await applyFirstWorkingImage(appid, j);
    }
    console.log("[steam-easygrid 4] Images replaced for", appid);
}

export async function setSteamAssetsForApp(appid: number) {
    const gameId = await getSteamGridDBId(appid);
    if (!gameId) return false;

    const realSteamIdResponse = await callAPI(`games/id/${gameId}?platformdata=steam`);
    if (realSteamIdResponse && realSteamIdResponse["data"]["external_platform_data"]["steam"].length > 0) {
        const realSteamIdStr = realSteamIdResponse["data"]["external_platform_data"]["steam"][0]["id"];
        console.log("[steam-easygrid 4] Real Steam ID:", realSteamIdStr);

        const imgUrls = [
            `https://shared.steamstatic.com/store_item_assets/steam/apps/${realSteamIdStr}/${realSteamIdResponse["data"]["external_platform_data"]["steam"][0]["metadata"]["library_capsule_full"]["image"]["english"]}`,
            `https://shared.steamstatic.com/store_item_assets/steam/apps/${realSteamIdStr}/${realSteamIdResponse["data"]["external_platform_data"]["steam"][0]["metadata"]["library_hero_full"]["image"]["english"]}`,
            `https://shared.steamstatic.com/store_item_assets/steam/apps/${realSteamIdStr}/${realSteamIdResponse["data"]["external_platform_data"]["steam"][0]["metadata"]["library_logo_full"]["image"]["english"]}`,
            `https://shared.steamstatic.com/store_item_assets/steam/apps/${realSteamIdStr}/${realSteamIdResponse["data"]["external_platform_data"]["steam"][0]["metadata"]["header_image_full"]["english"]}`,
        ];
        for (let j = 0; j < 4; j++) {
            const imageData = await fetchEncodedImage(imgUrls[j]);
            if (imageData) {
                await SteamClient.Apps.ClearCustomArtworkForApp(appid, j);
                SteamClient.Apps.SetCustomArtworkForApp(appid, imageData, getImageExtFromUrl(imgUrls[j]), j);
            }
        }

        console.log("[steam-easygrid 4] Images replaced for", appid);
        return true;
    }

    return false;
}

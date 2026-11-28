export async function resolve(specifier, context, nextResolve) {
    if (context.parentURL?.endsWith("/frontend/api.ts")) {
        if (["./backend", "./config", "./icon-refresh"].includes(specifier)) {
            return nextResolve(new URL("./api-mocks.mjs", import.meta.url).href, context);
        }
        if (specifier === "./pagination") {
            return nextResolve(new URL("../frontend/pagination.ts", import.meta.url).href, context);
        }
    }
    return nextResolve(specifier, context);
}

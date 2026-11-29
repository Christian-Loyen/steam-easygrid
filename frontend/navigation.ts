export function observeNavigation(
    browser: { on: (event: string, callback: () => void) => unknown },
    getPath: () => string | undefined,
    render: (path: string) => Promise<void>,
) {
    const update = () => {
        const path = getPath();
        if (path) {
            void render(path).catch((error) => console.error("[steam-easygrid 4] Failed to update library controls:", error));
        }
    };
    browser.on("finished-request", update);
    update();
}

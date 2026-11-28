export async function* pages<T>(fetchPage: (page: number) => Promise<T[]>, pageSize = 50): AsyncGenerator<T[]> {
    for (let page = 0; ; page++) {
        const results = await fetchPage(page);
        if (results.length === 0) return;
        yield results;
        if (results.length < pageSize) return;
    }
}

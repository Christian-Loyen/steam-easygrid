local raw_chunk_size = 5 * 1024 * 1024 * 3 / 4
local content = ""
local bytes_read = 0
local encoded_sizes = {}

local function encode(data)
    table.insert(encoded_sizes, #data)
    local groups = math.floor(#data / 3)
    local remainder = #data % 3
    assert(data == string.rep("abc", groups) .. string.sub("abc", 1, remainder))
    return string.rep("YWJj", groups) .. ({ [0] = "", [1] = "YQ==", [2] = "YWI=" })[remainder]
end

local modules = {
    logger = { info = function() end, error = function() end },
    millennium = {},
    http = { download = function() return { status = 200, bytes_written = #content } end },
    utils = { base64_encode = encode },
    icons = {}, backup = {}, json = {}, fs = {},
}
local env = setmetatable({
    require = function(name) return assert(modules[name], name) end,
    os = { getenv = os.getenv, remove = function() end },
    io = { open = function()
        local position = 0
        return {
            seek = function(_, mode, offset)
                assert(mode == "set")
                position = offset
                return position
            end,
            read = function(_, size)
                assert(size == raw_chunk_size, "must read only one raw chunk")
                local data = content:sub(position + 1, position + size)
                bytes_read = bytes_read + #data
                return #data > 0 and data or nil
            end,
            close = function() end,
        }
    end },
}, { __index = _G })
assert(loadfile("backend/main.lua", "t", env))()

for _, size in ipairs({ 0, 1, 2, 3, raw_chunk_size, raw_chunk_size + 1, raw_chunk_size + 2, raw_chunk_size * 2 + 2 }) do
    content = string.rep("abc", math.floor(size / 3)) .. string.sub("abc", 1, size % 3)
    bytes_read, encoded_sizes = 0, {}
    local id = env.download_image("test")
    if size == 0 then
        assert(id == "")
    else
        local parts = {}
        for i = 0, math.ceil(size / raw_chunk_size) do
            local part = env.get_image_chunk(id, i)
            if part == "" then break end
            table.insert(parts, part)
        end
        local actual = table.concat(parts)
        assert(bytes_read == size, "each byte should be read once")
        for _, encoded_size in ipairs(encoded_sizes) do
            assert(encoded_size <= raw_chunk_size, "encoding exceeded one chunk")
        end
        local expected = encode(content)
        assert(actual == expected, "chunked base64 differs from encoding the whole file")
        env.cleanup_image(id)
    end
end

content = "abc"
local first = env.download_image("same-url")
local second = env.download_image("same-url")
assert(first ~= second, "each download must have its own handle")
env.cleanup_image(first)
assert(env.get_image_chunk(second, 0) == "YWJj", "another download must remain available")
env.cleanup_image(second)

print("Image chunk tests passed")

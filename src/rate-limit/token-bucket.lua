-- KEYS[1] key | ARGV: capacity, refill_per_ms, now_ms, requested
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refill = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local requested = tonumber(ARGV[4])
local d = redis.call("HMGET", key, "tokens", "ts")
local tokens = tonumber(d[1])
local ts = tonumber(d[2])
if tokens == nil then
  tokens = capacity
else
  tokens = math.min(capacity, tokens + math.max(0, now - ts) * refill)
end
local allowed = 0
if tokens >= requested then tokens = tokens - requested; allowed = 1 end
redis.call("HMSET", key, "tokens", tokens, "ts", now)
redis.call("PEXPIRE", key, 60000)
return {allowed, math.floor(tokens)}

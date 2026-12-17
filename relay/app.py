"""The Flare: a small message relay for the DM page and the players' phones.

It speaks the few ntfy calls the two sites use, and nothing else:
  POST /<topic>                      publish one message (the body is the message, already encrypted by the page)
  GET  /<topic>/json?poll=1&since=…  the messages kept for that topic, one JSON object per line
  GET  /<topic>/sse                  the same messages live, as a server-sent event stream
  GET  /health                       "ok", used to wake the service and to keep it awake

Nothing is written to disk. Messages are kept in memory for 12 hours and are lost if the service restarts:
the DM page's "Start the session" sends everything the phones show again.
The relay cannot read anything: every message is encrypted in the browser before it is sent.
"""
import asyncio, json, os, re, secrets, time
from starlette.applications import Starlette
from starlette.responses import PlainTextResponse, Response, StreamingResponse
from starlette.routing import Route

KEEP_SECONDS = 12 * 3600          # how long a message is kept
MAX_PER_TOPIC = 4000              # and how many
MAX_TOPICS = 12                   # a stranger cannot fill the memory with made-up topics
MAX_BODY = 256 * 1024             # one message
TOPIC_RE = re.compile(r'^flare-[0-9a-f]{16,64}$')
CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Cache-Control', 'Access-Control-Max-Age': '86400',
        'Cache-Control': 'no-store'}

TOPICS = {}      # topic -> list of messages (dicts), oldest first
SUBS = {}        # topic -> set of asyncio.Queue
STARTED = int(time.time())


def _prune(topic):
    L = TOPICS.get(topic)
    if L is None: return
    cut = time.time() - KEEP_SECONDS
    while L and (L[0]['time'] < cut or len(L) > MAX_PER_TOPIC): L.pop(0)


def _since(value):
    """ntfy's 'since': a length of time (10h, 30m, 45s), a Unix time, or 'all'."""
    v = (value or '').strip().lower()
    if not v or v == 'all': return 0
    m = re.fullmatch(r'(\d+)\s*([smhd])', v)
    if m: return time.time() - int(m.group(1)) * {'s': 1, 'm': 60, 'h': 3600, 'd': 86400}[m.group(2)]
    if v.isdigit(): return int(v)
    return 0


async def health(request):
    return PlainTextResponse('ok', headers=CORS)


async def options(request):
    return Response(status_code=204, headers=CORS)


async def publish(request):
    topic = request.path_params['topic']
    if not TOPIC_RE.match(topic): return PlainTextResponse('no such topic', status_code=404, headers=CORS)
    if topic not in TOPICS and len(TOPICS) >= MAX_TOPICS:
        for t in [t for t in list(TOPICS) if not TOPICS[t] and not SUBS.get(t)]: TOPICS.pop(t, None)
        if len(TOPICS) >= MAX_TOPICS: return PlainTextResponse('too many topics', status_code=429, headers=CORS)
    body = await request.body()
    if len(body) > MAX_BODY: return PlainTextResponse('message too large', status_code=413, headers=CORS)
    msg = {'id': secrets.token_urlsafe(9), 'time': int(time.time()), 'event': 'message', 'topic': topic, 'message': body.decode('utf-8', 'replace')}
    TOPICS.setdefault(topic, []).append(msg); _prune(topic)
    for q in list(SUBS.get(topic, ())):
        try: q.put_nowait(msg)
        except asyncio.QueueFull: pass
    return Response(json.dumps(msg), media_type='application/json', headers=CORS)


async def poll(request):
    topic = request.path_params['topic']
    if not TOPIC_RE.match(topic): return PlainTextResponse('no such topic', status_code=404, headers=CORS)
    _prune(topic); t0 = _since(request.query_params.get('since'))
    out = ''.join(json.dumps(m) + '\n' for m in TOPICS.get(topic, []) if m['time'] >= t0)
    return Response(out, media_type='application/x-ndjson', headers=CORS)


async def sse(request):
    topic = request.path_params['topic']
    if not TOPIC_RE.match(topic): return PlainTextResponse('no such topic', status_code=404, headers=CORS)
    q = asyncio.Queue(maxsize=500); SUBS.setdefault(topic, set()).add(q)

    async def stream():
        try:
            yield 'event: open\ndata: ' + json.dumps({'id': secrets.token_urlsafe(9), 'time': int(time.time()), 'event': 'open', 'topic': topic}) + '\n\n'
            while True:
                try:
                    m = await asyncio.wait_for(q.get(), timeout=20)
                    yield 'data: ' + json.dumps(m) + '\n\n'
                except asyncio.TimeoutError:
                    yield ': keepalive\n\n'
                if await request.is_disconnected(): break
        finally:
            SUBS.get(topic, set()).discard(q)

    return StreamingResponse(stream(), media_type='text/event-stream', headers=dict(CORS, **{'X-Accel-Buffering': 'no', 'Connection': 'keep-alive'}))


async def home(request):
    n = sum(len(v) for v in TOPICS.values()); s = sum(len(v) for v in SUBS.values())
    return PlainTextResponse('The Flare relay is running.\nUp %d minutes. %d message(s) held, %d listener(s).\n' % ((time.time() - STARTED) // 60, n, s), headers=CORS)


app = Starlette(routes=[
    Route('/', home), Route('/health', health), Route('/v1/health', health),
    Route('/{topic}/json', poll), Route('/{topic}/sse', sse),
    Route('/{topic}', publish, methods=['POST', 'PUT']),
    Route('/{rest:path}', options, methods=['OPTIONS']),
])

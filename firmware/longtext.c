#include "longtext.h"

static struct lt_slot slots[LT_SLOTS];
static lt_save_fn save_slot;

/* The text being received. have[] marks which key presses have arrived. */
static struct { uint8_t id, layer, total, have[LT_MAX], keys[2 * LT_MAX]; } in;
/* The text being typed, copied so that reprogramming a key while it types is safe. */
static struct { uint8_t len, pos, down, keys[2 * LT_MAX]; } out;

static void copy(uint8_t *to, const uint8_t *from, int n) { while (n-- > 0) *to++ = *from++; }
static void zero(uint8_t *to, int n) { while (n-- > 0) *to++ = 0; }

uint16_t lt_crc(const uint8_t *data, int len)
{
    uint16_t crc = 0xFFFF;
    while (len-- > 0) {
        crc ^= (uint16_t)(*data++ << 8);
        for (int i = 0; i < 8; i++) crc = (crc & 0x8000) ? (uint16_t)((crc << 1) ^ 0x1021) : (uint16_t)(crc << 1);
    }
    return crc;
}

static int valid_control(uint8_t id, uint8_t layer) { return id >= 1 && id <= 24 && layer >= 1 && layer <= LT_LAYERS; }

static int find(uint8_t id, uint8_t layer)
{
    for (int n = 0; n < LT_SLOTS; n++)
        if (slots[n].len && slots[n].id == id && slots[n].layer == layer) return n;
    return -1;
}

void lt_init(lt_save_fn save)
{
    save_slot = save;
    zero((uint8_t *)slots, sizeof(slots)); zero((uint8_t *)&in, sizeof(in)); zero((uint8_t *)&out, sizeof(out));
}

void lt_load(int n, const struct lt_slot *s)
{
    if (n < 0 || n >= LT_SLOTS || s->magic != LT_MAGIC || !s->len || s->len > LT_MAX) return;
    if (!valid_control(s->id, s->layer) || s->crc != lt_crc(s->keys, 2 * s->len) || find(s->id, s->layer) >= 0) return;
    slots[n] = *s;
}

const struct lt_slot *lt_find(uint8_t id, uint8_t layer) { int n = find(id, layer); return n < 0 ? 0 : &slots[n]; }

void lt_remove(uint8_t id, uint8_t layer)
{
    int n = find(id, layer);
    if (n < 0) return;
    zero((uint8_t *)&slots[n], sizeof(slots[n]));
    if (save_slot) save_slot(n, &slots[n]);
}

static int receive_part(const uint8_t *p)
{
    uint8_t total = p[5], offset = p[6], count = p[7];
    if (!total || total > LT_MAX || !count || count > LT_PER_MSG || offset + count > total) return LT_BAD;
    if (in.id != p[3] || in.layer != p[4] || in.total != total || offset == 0) {
        zero((uint8_t *)&in, sizeof(in));
        in.id = p[3]; in.layer = p[4]; in.total = total;
    }
    copy(in.keys + 2 * offset, p + 8, 2 * count);
    for (int i = 0; i < count; i++) in.have[offset + i] = 1;
    return LT_OK;
}

static int commit(const uint8_t *p)
{
    uint16_t want = (uint16_t)(p[6] | (p[7] << 8));
    int n;
    if (!in.total || in.id != p[3] || in.layer != p[4] || in.total != p[5]) return LT_INCOMPLETE;
    for (int i = 0; i < in.total; i++) if (!in.have[i]) return LT_INCOMPLETE;
    if (lt_crc(in.keys, 2 * in.total) != want) return LT_CRC;
    n = find(in.id, in.layer);
    for (int i = 0; n < 0 && i < LT_SLOTS; i++) if (!slots[i].len) n = i;
    if (n < 0) return LT_FULL;
    zero((uint8_t *)&slots[n], sizeof(slots[n]));
    slots[n].magic = LT_MAGIC; slots[n].crc = want;
    slots[n].id = in.id; slots[n].layer = in.layer; slots[n].len = in.total;
    copy(slots[n].keys, in.keys, 2 * in.total);
    zero((uint8_t *)&in, sizeof(in));
    if (save_slot) save_slot(n, &slots[n]);
    return LT_OK;
}

int lt_message(const uint8_t *p, uint8_t reply[63])
{
    const struct lt_slot *s;
    int status = LT_OK;
    if (p[0] != 3 || p[1] != 0xFA || p[2] < 0x30 || p[2] > 0x34) return 0;
    if (!valid_control(p[3], p[4])) status = LT_BAD;
    else if (p[2] == 0x30) status = receive_part(p);
    else if (p[2] == 0x31) status = commit(p);
    else if (p[2] == 0x33) lt_remove(p[3], p[4]);
    s = status == LT_BAD ? 0 : lt_find(p[3], p[4]);
    if (p[2] == 0x34 && s && p[5] < s->len) {           /* FA 34 id layer total offset count, then the pairs */
        int count = s->len - p[5] > LT_PER_MSG ? LT_PER_MSG : s->len - p[5];
        reply[0] = 0xFA; reply[1] = 0x34; reply[2] = p[3]; reply[3] = p[4]; reply[4] = s->len; reply[5] = p[5]; reply[6] = (uint8_t)count;
        copy(reply + 7, s->keys + 2 * p[5], 2 * count);
        return 7 + 2 * count;
    }
    if (p[2] == 0x34) status = LT_BAD;
    reply[0] = 0xFA; reply[1] = p[2]; reply[2] = p[3]; reply[3] = p[4]; reply[4] = (uint8_t)status;
    reply[5] = s ? s->len : 0; reply[6] = s ? (uint8_t)s->crc : 0; reply[7] = s ? (uint8_t)(s->crc >> 8) : 0;
    return 8;
}

int lt_start(uint8_t id, uint8_t layer)
{
    const struct lt_slot *s = lt_find(id, layer);
    if (!s) return 0;
    if (out.len) return 1;      /* already typing: ignore the press rather than mix two texts */
    copy(out.keys, s->keys, 2 * s->len);
    out.pos = 0; out.down = 0; out.len = s->len;
    return 1;
}

int lt_tick(uint8_t *mods, uint8_t *key)
{
    if (!out.len) return 0;
    if (out.down) {             /* release every key before the next, so "aa" is two letters */
        *mods = 0; *key = 0; out.down = 0;
        if (++out.pos >= out.len) out.len = 0;
    } else {
        *mods = out.keys[2 * out.pos]; *key = out.keys[2 * out.pos + 1]; out.down = 1;
    }
    return 1;
}

void lt_stop(void) { out.len = 0; out.down = 0; }

/* See keypad.h. Scanning, bindings and message handling follow the original keypad and deck-macropad (MIT,
 * github.com/vv7r/deck-macropad). */
#include "keypad.h"

static struct kp_layer layers[KP_LAYERS];
static uint8_t dirty[KP_LAYERS], layer;

static void copy(uint8_t *to, const uint8_t *from, int n) { while (n-- > 0) *to++ = *from++; }
static void zero(void *to, int n) { uint8_t *t = to; while (n-- > 0) *t++ = 0; }
static int differ(const uint8_t *a, const uint8_t *b, int n) { while (n-- > 0) if (*a++ != *b++) return 1; return 0; }
static int is_turn(int id) { return id >= 16 && (id - 16) % 3 != 1; }
static int valid_id(int id) { return (id >= 1 && id <= 12) || (id >= 16 && id < KP_IDS); }
int kp_active_layer(void) { return layer; }

/* ---- events: filled by the interrupt, emptied by the main task ---- */
#define EVENTS 32
#define EV_LAYER 0xFF
static volatile uint8_t ev_id[EVENTS], ev_down[EVENTS], ev_w, ev_r;
static void event(uint8_t id, uint8_t down)
{
    uint8_t n = (uint8_t)((ev_w + 1) % EVENTS);
    if (n == ev_r) return;
    ev_id[ev_w] = id; ev_down[ev_w] = down; ev_w = n;
}

static const uint8_t matrix[KP_COLS][4] = { { 1, 2, 3, 4 }, { 5, 6, 7, 8 }, { 9, 10, 11, 12 }, { 17, 20, 23, 0 } };
static uint8_t key_state[KP_COLS], key_count[KP_COLS][4];
void kp_scan_column(int col, uint8_t rows)
{
    for (int r = 0; r < 4; r++) {
        uint8_t bit = (uint8_t)(1 << r);
        if (!((rows ^ key_state[col]) & bit)) { key_count[col][r] = 0; continue; }
        if (++key_count[col][r] < 3) continue;          /* the same for 3 looks, about 12 ms */
        key_count[col][r] = 0; key_state[col] ^= bit;
        if (matrix[col][r]) event(matrix[col][r], (rows & bit) != 0);
    }
}

static struct { uint8_t prev, first, both; } dials[KP_DIALS];
void kp_scan_dial(int d, int a, int b)
{
    uint8_t s = (uint8_t)((a ? 2 : 0) | (b ? 1 : 0));
    if (s == dials[d].prev) return;
    if (dials[d].prev == 3) { dials[d].first = s == 1 ? 1 : s == 2 ? 2 : 0; dials[d].both = 0; }
    if (s == 0) dials[d].both = 1;
    if (s == 3) {                                       /* back at rest: one whole click of the dial */
        if (dials[d].both && dials[d].first) {
            uint8_t id = (uint8_t)(16 + 3 * d + (dials[d].first == 1 ? 0 : 2));
            event(id, 1); event(id, 0);
        }
        dials[d].first = 0; dials[d].both = 0;
    }
    dials[d].prev = s;
}

static uint8_t layer_state, layer_count;
void kp_scan_layer_button(int pressed)
{
    if ((pressed != 0) == layer_state) { layer_count = 0; return; }
    if (++layer_count < 20) return;
    layer_count = 0; layer_state = pressed != 0;
    if (layer_state) event(EV_LAYER, 1);
}

/* ---- reports to the PC ---- */
enum { ST_KEY = 1, ST_MEDIA, ST_MOUSE, ST_WAIT, ST_TEXT };
struct step { uint8_t type, a, b, c; uint16_t n; };
#define STEPS 128
static struct step steps[STEPS];
static uint8_t st_w, st_r, text_on;
static uint16_t wait_ticks;
static int steps_free(void) { return (st_r + STEPS - st_w - 1) % STEPS; }
static void step(uint8_t type, uint8_t a, uint8_t b, uint8_t c, uint16_t n)
{
    struct step *s = &steps[st_w];
    s->type = type; s->a = a; s->b = b; s->c = c; s->n = n;
    st_w = (uint8_t)((st_w + 1) % STEPS);
}

/* Held controls keep their own copy, so changing layer or reprogramming can't leave a key stuck down. */
static struct { uint8_t kind, mods, key; uint16_t media; uint8_t button; } held[KP_IDS];
static uint8_t step_mods, step_key, step_button;
static uint16_t step_media;
static uint8_t sent_keys[9], sent_media[3], sent_mouse[5];
static int8_t wheel;

/* Sends at most one changed report. Returns 1 only when the PC already has everything, so no change is skipped. */
static int in_step(void)
{
    uint8_t k[9] = { 1 }, m[3] = { 5 }, mouse[5] = { 2 };
    uint16_t media = step_media;
    int n = 3;
    k[1] = step_mods; mouse[1] = step_button;
    if (step_key) k[n++] = step_key;
    for (int id = 1; id < KP_IDS; id++) {
        k[1] |= held[id].mods; mouse[1] |= held[id].button;
        if (held[id].key && n < 9) k[n++] = held[id].key;
        if (!media) media = held[id].media;
    }
    m[1] = (uint8_t)media; m[2] = (uint8_t)(media >> 8); mouse[4] = (uint8_t)wheel;
    if (differ(k, sent_keys, 9)) { if (kp_out_keys(k)) copy(sent_keys, k, 9); return 0; }
    if (differ(m, sent_media, 3)) { if (kp_out_media(m)) copy(sent_media, m, 3); return 0; }
    if (wheel || mouse[1] != sent_mouse[1]) { if (kp_out_mouse(mouse)) { wheel = 0; copy(sent_mouse, mouse, 5); } return 0; }
    return 1;
}

static void act(uint8_t id, uint8_t down)
{
    struct kp_binding *b = &layers[layer].b[id];
    int turn = is_turn(id), n;
    if (!down) { zero(&held[id], sizeof(held[id])); return; }
    if (lt_find(id, (uint8_t)(layer + 1))) { if (steps_free() > 0) step(ST_TEXT, id, (uint8_t)(layer + 1), 0, 0); return; }
    switch (b->kind) {
    case KP_KEYS:
        n = b->count > KP_CHORDS ? KP_CHORDS : b->count ? b->count : 1;     /* 0 means a modifier on its own */
        if (n == 1 && !turn) { held[id].kind = KP_KEYS; held[id].mods = b->data[0]; held[id].key = b->data[1]; return; }
        if (steps_free() < 3 * n) return;
        for (int i = 0; i < n; i++) {
            step(ST_KEY, b->data[2 * i], b->data[2 * i + 1], 0, 0);
            step(ST_KEY, 0, 0, 0, 0);
            if (b->delay && i + 1 < n) step(ST_WAIT, 0, 0, 0, b->delay);
        }
        return;
    case KP_MEDIA:
        if (!turn) { held[id].kind = KP_MEDIA; held[id].media = (uint16_t)(b->data[0] | b->data[1] << 8); return; }
        if (steps_free() < 2) return;
        step(ST_MEDIA, 0, 0, 0, (uint16_t)(b->data[0] | b->data[1] << 8)); step(ST_MEDIA, 0, 0, 0, 0);
        return;
    case KP_MOUSE:                                      /* data: modifiers, buttons, x, y, wheel */
        if (steps_free() < 2) return;
        if (b->data[4]) step(ST_MOUSE, b->data[0], 0, b->data[4], 0);
        else if (!turn) { held[id].kind = KP_MOUSE; held[id].mods = b->data[0]; held[id].button = b->data[1] & 7; return; }
        else step(ST_MOUSE, b->data[0], b->data[1] & 7, 0, 0);
        step(ST_MOUSE, 0, 0, 0, 0);
        return;
    default:
        return;
    }
}

static void play(void)
{
    struct step *s;
    if (wait_ticks) { wait_ticks--; return; }
    if (text_on) { if (lt_tick(&step_mods, &step_key)) return; text_on = 0; }
    if (st_r == st_w) return;
    s = &steps[st_r]; st_r = (uint8_t)((st_r + 1) % STEPS);
    if (s->type == ST_KEY) { step_mods = s->a; step_key = s->b; }
    else if (s->type == ST_MEDIA) step_media = s->n;
    else if (s->type == ST_MOUSE) { step_mods = s->a; step_button = s->b; wheel = (int8_t)s->c; }
    else if (s->type == ST_WAIT) wait_ticks = (uint16_t)((s->n + 4) / 5);
    else if (s->type == ST_TEXT) text_on = (uint8_t)lt_start(s->a, s->b);
}

/* ---- lights: the original's five modes, one setting per layer ---- */
/* Kept well below full brightness so all the lights together stay within what a USB port supplies. */
static const uint8_t colours[8][3] = {
    { 60, 60, 60 }, { 120, 0, 0 }, { 110, 35, 0 }, { 90, 70, 0 }, { 0, 110, 0 }, { 0, 80, 80 }, { 0, 0, 120 }, { 70, 0, 90 },
};
static uint8_t glow[KP_LEDS], run_at[2], run_wait;      /* run_at: the light that is running along the keys, 0 = none */
static void light_press(uint8_t id)
{
    uint8_t mode = layers[layer].light & 15;
    if (id > KP_LEDS) return;
    if (mode == 2) { run_at[0] = id; run_wait = 0; }
    else if (mode == 3) { run_at[1] = id; run_wait = 0; }
    else if (mode == 4) glow[id - 1] = 25;
}
static void lights_reset(void) { zero(glow, sizeof(glow)); zero(run_at, sizeof(run_at)); }

void kp_lights(uint8_t rgb[KP_LEDS][3])
{
    uint8_t code = layers[layer].light, mode = code & 15;
    const uint8_t *c = colours[mode == 5 ? 0 : (code >> 4) & 7];
    for (int i = 0; i < KP_LEDS; i++) {
        int on = mode == 1 || mode == 5 || glow[i] || run_at[0] == i + 1 || run_at[1] == i + 1;
        for (int j = 0; j < 3; j++) rgb[i][j] = on ? c[j] : 0;
        if (glow[i] && !(held[i + 1].kind)) glow[i]--;
    }
    if (++run_wait < 3) return;
    run_wait = 0;
    if (run_at[0] && ++run_at[0] > KP_LEDS) run_at[0] = 0;
    if (run_at[1]) run_at[1]--;
}

/* ---- settings messages ---- */
static uint8_t read_layer, read_at;                     /* a "read layer" request being answered, one control per tick */
static const uint8_t read_order[] = { 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 18, 17, 16, 21, 20, 19, 24, 23, 22 };
static uint8_t reply[64], reply_waiting;

static void answer_control(uint8_t id, int l)
{
    const struct kp_binding *b = &layers[l].b[id];
    const struct lt_slot *t = lt_find(id, (uint8_t)(l + 1));
    zero(reply, sizeof(reply));
    reply[0] = 3; reply[1] = 0xFA; reply[2] = id; reply[3] = (uint8_t)(l + 1);
    if (t) { reply[4] = KP_TEXT; reply[10] = t->len; reply[11] = (uint8_t)t->crc; reply[12] = (uint8_t)(t->crc >> 8); }
    else {
        reply[4] = b->kind; reply[5] = (uint8_t)b->delay; reply[6] = (uint8_t)(b->delay >> 8); reply[10] = b->count;
        if (b->delay) reply[7] = 'K';                   /* tells the app that 5 and 6 are a delay in this format */
        copy(reply + 11, b->data, sizeof(b->data));
    }
    reply_waiting = 1;
}

static void bind(const uint8_t *p, int l)
{
    struct kp_binding *b = &layers[l].b[p[2]];
    if (p[4] == 5) {                                    /* delay between the steps already set */
        b->delay = (uint16_t)(p[5] | p[6] << 8); if (b->delay > 6000) b->delay = 6000;
        dirty[l] = 1; return;
    }
    if (p[4] > KP_MOUSE) return;
    lt_remove(p[2], (uint8_t)(l + 1));
    zero(b, sizeof(*b));
    b->kind = p[4]; b->count = p[10]; copy(b->data, p + 11, sizeof(b->data));
    dirty[l] = 1;
}

static void message(const uint8_t *p)
{
    int l = p[3] - 1, n;
    if (p[0] != 3) return;
    if (p[1] == 0xFE) {
        if (l < 0 || l >= KP_LAYERS) return;
        if (p[2] == 0xB0) { layers[l].light = p[12]; dirty[l] = 1; if (l == layer) lights_reset(); return; }
        if (valid_id(p[2])) bind(p, l);
    } else if (p[1] == 0xFD && p[2] == 0xFE && p[3] == 0xFF) {
        for (int i = 0; i < KP_LAYERS; i++) if (dirty[i]) { dirty[i] = 0; kp_out_save_layer(i, &layers[i]); }
    } else if (p[1] == 0xFB && p[2] == 0xFB && p[3] == 0xFB) {
        /* The original answers FB 0C 03 and zeros. The rest says which firmware this is. */
        static const uint8_t about[] = { 3, 0xFB, 12, 3, 'K', 'P', KP_VERSION, LT_MAX, LT_SLOTS };
        zero(reply, sizeof(reply)); copy(reply, about, sizeof(about)); reply[9] = (uint8_t)(layer + 1); reply_waiting = 1;
    } else if (p[1] == 0xFA) {
        zero(reply, sizeof(reply));
        n = lt_message(p, reply + 1);
        if (n) { reply[0] = 3; reply_waiting = 1; }
        else if (p[2] == 12 && p[3] == 3 && p[4] >= 1 && p[4] <= KP_LAYERS) { read_layer = p[4]; read_at = 0; reply_waiting = 0; }
    } else if (p[1] == 0xEF && p[2] == 0xEF) kp_out_update_mode();      /* the original's hidden command */
}

/* ---- main task ---- */
#define RX 8
static uint8_t rx[RX][64];
static volatile uint8_t rx_w, rx_r;
void kp_receive(const uint8_t *p, int len)
{
    uint8_t n = (uint8_t)((rx_w + 1) % RX);
    if (len < 3 || p[0] != 3 || n == rx_r) return;      /* the report's 65th byte arrives on its own and is ignored */
    zero(rx[rx_w], 64); copy(rx[rx_w], p, len > 64 ? 64 : len);
    rx_w = n;
}

static uint8_t stuck;
static void forget_presses(void)                        /* the PC is off or asleep: don't replay old presses later */
{
    ev_r = ev_w; st_r = st_w; text_on = 0; wait_ticks = 0; wheel = 0; lt_stop();
    zero(held, sizeof(held)); step_mods = step_key = step_button = 0; step_media = 0;
}

void kp_tick(void)
{
    if (reply_waiting) { if (kp_out_reply(reply)) reply_waiting = 0; }
    else if (read_layer) {
        answer_control(read_order[read_at], read_layer - 1);
        if (++read_at == sizeof(read_order)) read_layer = 0;
    } else if (rx_r != rx_w) { message(rx[rx_r]); rx_r = (uint8_t)((rx_r + 1) % RX); }

    if (!in_step()) { if (++stuck >= 200) { stuck = 0; forget_presses(); } return; }
    stuck = 0;
    while (ev_r != ev_w) {
        uint8_t id = ev_id[ev_r], down = ev_down[ev_r];
        ev_r = (uint8_t)((ev_r + 1) % EVENTS);
        if (id == EV_LAYER) { layer = (uint8_t)((layer + 1) % KP_LAYERS); lights_reset(); continue; }
        if (down) light_press(id);
        act(id, down);
        if (!is_turn(id)) break;                        /* one key change per report, so a quick tap is never lost */
    }
    play();                                             /* takes effect next tick, so a step takes 10 ms */
}

void kp_init(void)
{
    static const uint8_t first_light[KP_LAYERS] = { 0x61, 0x41, 0x71 };     /* blue, green, purple, always on */
    zero(layers, sizeof(layers)); zero(dirty, sizeof(dirty)); zero(held, sizeof(held)); zero(steps, sizeof(steps));
    zero(key_state, sizeof(key_state)); zero(key_count, sizeof(key_count)); zero(dials, sizeof(dials));
    layer = 0; ev_w = ev_r = 0; st_w = st_r = 0; text_on = 0; wait_ticks = 0; wheel = 0; stuck = 0; rx_w = rx_r = 0;
    layer_state = layer_count = 0; read_layer = read_at = reply_waiting = 0;
    step_mods = step_key = step_button = 0; step_media = 0;
    zero(sent_keys, 9); zero(sent_media, 3); zero(sent_mouse, 5);
    sent_keys[0] = 1; sent_media[0] = 5; sent_mouse[0] = 2;
    lights_reset(); run_wait = 0;
    for (int d = 0; d < KP_DIALS; d++) dials[d].prev = 3;
    for (int l = 0; l < KP_LAYERS; l++) {
        layers[l].magic = KP_MAGIC; layers[l].light = first_light[l];
        for (int id = 1; id <= 12 && l == 0; id++) {    /* F13 to F24 until the keypad is programmed */
            layers[l].b[id].kind = KP_KEYS; layers[l].b[id].count = 1; layers[l].b[id].data[1] = (uint8_t)(0x68 + id - 1);
        }
    }
    lt_init(kp_out_save_text);
}

void kp_load_layer(int n, const struct kp_layer *l)
{
    if (n < 0 || n >= KP_LAYERS || l->magic != KP_MAGIC) return;
    layers[n] = *l;
}

/* Entry points for test/keypad.test.js only; not part of the firmware. */
#include "keypad.h"
#define EXPORT(n) __attribute__((export_name(#n)))
extern int js_out(int kind, const void *p, int size);   /* kind: 0 keys, 1 media, 2 mouse, 3 reply, 4 update mode, 10+ layer, 20+ text */
static uint8_t msg[64], rgb[KP_LEDS][3]; static struct kp_layer flash_layer; static struct lt_slot flash_text;
int  kp_out_keys(const uint8_t r[9]) { return js_out(0, r, 9); }
int  kp_out_media(const uint8_t r[3]) { return js_out(1, r, 3); }
int  kp_out_mouse(const uint8_t r[5]) { return js_out(2, r, 5); }
int  kp_out_reply(const uint8_t r[64]) { return js_out(3, r, 64); }
void kp_out_save_layer(int n, const struct kp_layer *l) { js_out(10 + n, l, (int)sizeof(*l)); }
void kp_out_save_text(int n, const struct lt_slot *s) { js_out(20 + n, s, (int)sizeof(*s)); }
void kp_out_update_mode(void) { js_out(4, 0, 0); }
EXPORT(k_init) void k_init(void) { kp_init(); }
EXPORT(k_msg) uint8_t *k_msg(void) { return msg; }
EXPORT(k_receive) void k_receive(int len) { kp_receive(msg, len); }
EXPORT(k_tick) void k_tick(void) { kp_tick(); }
EXPORT(k_column) void k_column(int c, int rows) { kp_scan_column(c, (uint8_t)rows); }
EXPORT(k_dial) void k_dial(int d, int a, int b) { kp_scan_dial(d, a, b); }
EXPORT(k_button) void k_button(int p) { kp_scan_layer_button(p); }
EXPORT(k_lights) uint8_t *k_lights(void) { kp_lights(rgb); return rgb[0]; }
EXPORT(k_layer) int k_layer(void) { return kp_active_layer(); }
EXPORT(k_flash_layer) struct kp_layer *k_flash_layer(void) { return &flash_layer; }
EXPORT(k_flash_text) struct lt_slot *k_flash_text(void) { return &flash_text; }
EXPORT(k_load_layer) void k_load_layer(int n) { kp_load_layer(n, &flash_layer); }
EXPORT(k_load_text) void k_load_text(int n) { lt_load(n, &flash_text); }

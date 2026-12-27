/* Entry points for the test only; not part of the firmware. */
#include "longtext.h"
#define EXPORT(n) __attribute__((export_name(#n)))
extern void js_save(int n, const struct lt_slot *s, int size);
static uint8_t msg[64], reply[63], step[2]; static struct lt_slot flash;
static void save(int n, const struct lt_slot *s) { js_save(n, s, (int)sizeof(*s)); }
EXPORT(t_init) void t_init(void) { lt_init(save); }
EXPORT(t_msg) uint8_t *t_msg(void) { return msg; }
EXPORT(t_reply) uint8_t *t_reply(void) { return reply; }
EXPORT(t_step) uint8_t *t_step(void) { return step; }
EXPORT(t_flash) struct lt_slot *t_flash(void) { return &flash; }
EXPORT(t_send) int t_send(void) { return lt_message(msg, reply); }
EXPORT(t_load) void t_load(int n) { lt_load(n, &flash); }
EXPORT(t_start) int t_start(int id, int layer) { return lt_start((uint8_t)id, (uint8_t)layer); }
EXPORT(t_tick) int t_tick(void) { return lt_tick(&step[0], &step[1]); }

/* KeyPad firmware: everything that isn't chip-specific, so it can be tested on a PC.
 * keypad_main.c supplies the kp_out_* functions and reads the pins. */
#ifndef KEYPAD_H
#define KEYPAD_H
#include "longtext.h"

#define KP_VERSION   1
#define KP_IDS       25     /* 1-12 keys, 16-24 dials (turn left, press, turn right) */
#define KP_LAYERS    3
#define KP_CHORDS    18
#define KP_LEDS      12
#define KP_DIALS     3
#define KP_COLS      4
#define KP_MAGIC     0x3150504Bu

enum { KP_NONE, KP_KEYS, KP_MEDIA, KP_MOUSE, KP_TEXT = 6 };

struct kp_binding { uint8_t kind, count, data[2 * KP_CHORDS]; uint16_t delay; };
struct kp_layer { uint32_t magic; uint8_t light, spare[3]; struct kp_binding b[KP_IDS]; };  /* one is saved per layer */

/* Supplied by keypad_main.c. The first four return 1 when the PC took the report. */
int  kp_out_keys(const uint8_t report[9]);
int  kp_out_media(const uint8_t report[3]);
int  kp_out_mouse(const uint8_t report[5]);
int  kp_out_reply(const uint8_t report[64]);
void kp_out_save_layer(int n, const struct kp_layer *l);
void kp_out_save_text(int n, const struct lt_slot *s);
void kp_out_update_mode(void);

void kp_init(void);
void kp_load_layer(int n, const struct kp_layer *from_flash);
/* Called from the 1 ms interrupt. */
void kp_scan_column(int col, uint8_t rows);             /* bit set = pressed */
void kp_scan_dial(int dial, int a, int b);              /* pin levels */
void kp_scan_layer_button(int pressed);
void kp_receive(const uint8_t *p, int len);             /* a message from the PC */
/* Called from the main task. */
void kp_tick(void);                                     /* every 5 ms */
void kp_lights(uint8_t rgb[KP_LEDS][3]);                /* every 20 ms */
int  kp_active_layer(void);
#endif

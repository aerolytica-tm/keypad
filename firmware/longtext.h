/* Long text for macro keypads: stores and types up to LT_MAX key presses per control.
 * Plain C with no chip or SDK calls, so it can be tested on a PC and dropped into any firmware. */
#ifndef LONGTEXT_H
#define LONGTEXT_H
#include <stdint.h>

#define LT_MAX      120     /* key presses per text */
#define LT_SLOTS    16      /* texts on the whole keypad */
#define LT_PER_MSG  28      /* key presses carried by one 64-byte message */
#define LT_LAYERS   3
#define LT_MAGIC    0x4C54u

struct lt_slot {            /* one of these is saved to flash per text */
    uint16_t magic, crc;
    uint8_t id, layer, len, spare;
    uint8_t keys[2 * LT_MAX];   /* modifiers, key; the same pairs the original protocol uses */
};

enum { LT_OK = 0, LT_BAD = 1, LT_INCOMPLETE = 2, LT_CRC = 3, LT_FULL = 4 };

/* The firmware supplies this: save slot n to flash (its len is 0 when the text was removed). */
typedef void (*lt_save_fn)(int n, const struct lt_slot *slot);

void lt_init(lt_save_fn save);
void lt_load(int n, const struct lt_slot *from_flash);  /* ignores anything damaged */
void lt_remove(uint8_t id, uint8_t layer);              /* call when a control gets an ordinary binding */
const struct lt_slot *lt_find(uint8_t id, uint8_t layer);

/* Messages (byte 0 is the report number, 3):
 *   03 FA 30 id layer total offset count  then count pairs    part of a text
 *   03 FA 31 id layer total crcLo crcHi                       check it and save it
 *   03 FA 32 id layer                                         ask for length and checksum
 *   03 FA 33 id layer                                         remove
 *   03 FA 34 id layer offset                                  read back up to 28 pairs
 * layer counts from 1. Nothing replaces a saved text until 31 has checked the whole of the new one.
 * Returns the reply length to send back, or 0 if the message is not one of these. */
int lt_message(const uint8_t *p, uint8_t reply[63]);

/* Typing. Call lt_tick regularly; it returns 1 when *mods and *key should be sent. */
int  lt_start(uint8_t id, uint8_t layer);               /* 1 if this control has a long text */
int  lt_tick(uint8_t *mods, uint8_t *key);
void lt_stop(void);

uint16_t lt_crc(const uint8_t *data, int len);          /* CRC-16/CCITT-FALSE */
#endif

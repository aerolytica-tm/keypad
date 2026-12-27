/* The chip-specific part of the KeyPad firmware, for board AX-@12key_VT3_V20 (JieLi AC6321A, 12 keys, 3 dials).
 * tools/build-firmware.py puts this in place of the SDK's app_idle.c. USB only: no Bluetooth, no battery charging.
 * Pins were read out of the original firmware's own set-up code (see README.md). Structure follows deck-macropad (MIT). */
#include "system/app_core.h"
#include "system/includes.h"
#include "server/server_core.h"
#include "app_config.h"
#include "app_action.h"
#include "asm/gpio.h"
#include "asm/ledc.h"
#include "usb/device/hid.h"
#include "keypad.h"

void usb_start(void);
void usb1_iomode(u32 enable);
u32  custom_hid_tx_data(const usb_dev usb_id, const u8 *buffer, u32 len);
void custom_hid_set_rx_hook(void *priv, void (*rx_hook)(void *priv, u8 *buf, u32 len));
u32  hid_send_data(const void *p, u32 len);
void ledc_init(const struct ledc_platform_data *arg);
void ledc_rgb_to_buf(u8 r, u8 g, u8 b, u8 *buf, int idx);
void ledc_send_rgbbuf_isr(u8 index, u8 *rgbbuf, u32 led_num, u16 again_cnt);
void go_mask_usb_updata(void);
u16  usb_read_sofframe(const usb_dev id);

#define PIN_LAYER   IO_PORTB_04     /* high when pressed */
#define PIN_POWER   IO_PORTA_06     /* an input the original pulls down; not used here */
#define PIN_STATUS  IO_PORTA_08     /* power light, left off */
static const u8 cols[KP_COLS] = { IO_PORTA_02, IO_PORTA_01, IO_PORTA_00, IO_PORTB_02 };
static const u8 rows[4] = { IO_PORTB_08, IO_PORTB_09, IO_PORTA_03, IO_PORTA_04 };
static const u8 dial_pins[KP_DIALS][2] = {          /* the pin that falls first when turned left, then the other */
    { IO_PORTA_07, IO_PORTB_01 }, { IO_PORT_DM1, IO_PORT_DP1 }, { IO_PORTB_03, IO_PORTB_00 },
};

/* Saved settings: ids 1 to 49 are free for the application. */
#define SAVE_LAYER  10              /* 10 to 12 */
#define SAVE_TEXT   20              /* 20 to 35 */
static struct kp_layer layer_buf __attribute__((aligned(4)));
static struct lt_slot text_buf __attribute__((aligned(4)));

int  kp_out_keys(const uint8_t r[9]) { return hid_send_data(r, 9) == 9; }
int  kp_out_media(const uint8_t r[3]) { return hid_send_data(r, 3) == 3; }
int  kp_out_mouse(const uint8_t r[5]) { return hid_send_data(r, 5) == 5; }
int  kp_out_reply(const uint8_t r[64])
{
    u8 last = 0;                    /* a report is 65 bytes: 64, then 1 */
    if (custom_hid_tx_data(0, r, 64) != 64) return 0;
    custom_hid_tx_data(0, &last, 1);
    return 1;
}
void kp_out_save_layer(int n, const struct kp_layer *l) { memcpy(&layer_buf, l, sizeof(*l)); syscfg_write(SAVE_LAYER + n, &layer_buf, sizeof(*l)); }
void kp_out_save_text(int n, const struct lt_slot *s) { memcpy(&text_buf, s, sizeof(*s)); syscfg_write(SAVE_TEXT + n, &text_buf, sizeof(*s)); }
void kp_out_update_mode(void) { go_mask_usb_updata(); }

static void pin_in(u8 io, int up)
{
    gpio_set_direction(io, 1);
    gpio_set_pull_down(io, !up);
    gpio_set_pull_up(io, up);
    gpio_set_die(io, 1);
}

static u8 col;
static void scan(void *priv)        /* every 1 ms, in an interrupt */
{
    u8 pressed = 0;
    for (int r = 0; r < 4; r++) if (!gpio_read(rows[r])) pressed |= BIT(r);
    pin_in(cols[col], 1);
    kp_scan_column(col, pressed);
    col = (col + 1) % KP_COLS;
    gpio_direction_output(cols[col], 0);
    for (int d = 0; d < KP_DIALS; d++) kp_scan_dial(d, gpio_read(dial_pins[d][0]) != 0, gpio_read(dial_pins[d][1]) != 0);
    kp_scan_layer_button(gpio_read(PIN_LAYER) != 0);
}

static void receive(void *priv, u8 *buf, u32 len) { kp_receive(buf, len); }

/* ---- lights: keys on PA5, layer lights on PA9 ---- */
#define KEY_CHAIN   15              /* the original drives 15 on this wire; 13 to 15 aren't keys */
static struct ledc_platform_data chain = {
    .index = 0, .port = IO_PORTA_05, .idle_level = 0, .out_inv = 0, .bit_inv = 1, .t_unit = t_42ns,
    .t1h_cnt = 24, .t1l_cnt = 7, .t0h_cnt = 7, .t0l_cnt = 24, .t_rest_cnt = 20000, .cbfun = NULL,
};
static u8 key_buf[3 * KEY_CHAIN + 3] __attribute__((aligned(4))), layer_lights[3 * KP_LAYERS + 3] __attribute__((aligned(4)));
static u16 last_frame;
static u8 quiet;

static void lights(void)            /* every 20 ms */
{
    u8 rgb[KP_LEDS][3];
    u16 frame = usb_read_sofframe(0);
    int off;
    if (frame != last_frame) quiet = 0; else if (quiet < 26) quiet++;
    last_frame = frame;
    if (quiet > 25) return;         /* the PC has been off or asleep for half a second, and the lights are already out */
    off = quiet == 25;
    kp_lights(rgb);
    for (int i = 0; i < KEY_CHAIN; i++) {
        if (off || i >= KP_LEDS) ledc_rgb_to_buf(0, 0, 0, key_buf, i);
        else ledc_rgb_to_buf(rgb[i][0], rgb[i][1], rgb[i][2], key_buf, i);
    }
    for (int i = 0; i < KP_LAYERS; i++) ledc_rgb_to_buf(0, 0, !off && i == kp_active_layer() ? 120 : 0, layer_lights, i);
    ledc_send_rgbbuf_isr(0, key_buf, KEY_CHAIN, 1);
    ledc_send_rgbbuf_isr(1, layer_lights, KP_LAYERS, 1);
}

static void main_tick(void *priv)   /* every 5 ms, in the main task */
{
    static u8 n;
    kp_tick();
    if ((++n & 3) == 0) lights();
}

static void start(void)
{
    /* Way back in: hold the Layer button while plugging in, and the keypad goes to USB update mode.
     * This comes before everything else so that it still works if a later step is broken. */
    int held = 0;
    pin_in(PIN_LAYER, 0);
    for (int i = 0; i < 10; i++) { os_time_dly(1); held += gpio_read(PIN_LAYER) != 0; }
    if (held == 10) go_mask_usb_updata();

    clk_set("sys", BT_NORMAL_HZ);
    kp_init();
    for (int i = 0; i < KP_LAYERS; i++)
        if (syscfg_read(SAVE_LAYER + i, &layer_buf, sizeof(layer_buf)) == sizeof(layer_buf)) kp_load_layer(i, &layer_buf);
    for (int i = 0; i < LT_SLOTS; i++)
        if (syscfg_read(SAVE_TEXT + i, &text_buf, sizeof(text_buf)) == sizeof(text_buf)) lt_load(i, &text_buf);

    usb1_iomode(1);                 /* dial 2 is wired to the second USB port's pins */
    for (int i = 0; i < 4; i++) { pin_in(cols[i], 1); pin_in(rows[i], 1); }
    for (int d = 0; d < KP_DIALS; d++) { pin_in(dial_pins[d][0], 1); pin_in(dial_pins[d][1], 1); }
    pin_in(PIN_POWER, 0);
    gpio_direction_output(PIN_STATUS, 0);
    gpio_direction_output(cols[0], 0);

    ledc_init(&chain);
    chain.index = 1; chain.port = IO_PORTA_09;
    ledc_init(&chain);

    usb_start();
    custom_hid_set_rx_hook(NULL, receive);
    usr_timer_add(NULL, scan, 1, 1);
    sys_timer_add(NULL, main_tick, 5);
}

static int on_event(struct application *app, struct sys_event *event) { return false; }
static int on_state(struct application *app, enum app_state state, struct intent *it)
{
    if (state == APP_STA_START && it && it->action == ACTION_IDLE_MAIN) start();
    return 0;
}
static const struct application_operation ops = { .state_machine = on_state, .event_handler = on_event };
REGISTER_APPLICATION(app_app_idle) = { .name = "idle", .action = ACTION_IDLE_MAIN, .ops = &ops, .state = APP_STA_DESTROY };

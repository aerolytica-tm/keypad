/* Puts a JieLi chip into its built-in USB update mode ("UBOOT1.00") from a Raspberry Pi. It writes nothing to the chip.
 *
 * As it powers up, the chip looks for a 16-bit signal, 0x16EF, on its USB wires: D+ is the clock, D- the data, highest bit
 * first, read as D+ rises. When the chip has seen it, it pulls D+ up to join the PC, and we must let go of both wires at once.
 * How it works: https://github.com/vv7r/deck-macropad/tree/main/hardware/usbkey (MIT) and
 * https://github.com/kagaimiq/jl-uboot-tool/blob/main/docs/how-to-enter-uboot.md
 *
 * Works with any Raspberry Pi before the Pi 5. See README.md for the wiring.
 * Build:  gcc -O2 -Wall -o usbkey usbkey.c
 * Use:    ./usbkey check                 only listens, to check the wiring
 *         sudo ./usbkey send [seconds]   sends the signal (10 seconds unless given)
 */
#include <stdint.h>

#define PIN_DP 17 /* header pin 11. These two are in the same place on every Pi model. */
#define PIN_DM 22 /* header pin 15 */
#define KEY 0x16EFu
#define HALF_US 10  /* half a clock period: about 50 kHz */
#define SETTLE_US 4 /* time for D+ to settle after we let go */

/* Supplied by the Pi code below, or by the simulated chip in test/usbkey.test.js. */
void line_level(int pin, int high);
void line_drive(int pin);
void line_release(int pin);
int line_read(int pin);
void wait_us(uint32_t us);
uint32_t now_us(void);

/* D+ has just been driven low. Let go: the PC's pull-down keeps it low unless the chip is now pulling it up. */
static int chip_attached(void) {
  line_release(PIN_DP);
  wait_us(SETTLE_US);
  if (!line_read(PIN_DP)) return 0;
  wait_us(3);
  return line_read(PIN_DP); /* the second look ignores a glitch */
}

/* Returns 1 as soon as the chip joins, or 0 when time runs out. Both wires are always released on return. */
int send_key(uint32_t limit_us, volatile const int *stop) {
  uint32_t start = now_us();
  int found = 0;
  line_level(PIN_DP, 0);
  line_level(PIN_DM, 0);
  while (!found && !*stop && now_us() - start < limit_us) {
    line_drive(PIN_DM);
    for (int bit = 15; bit >= 0 && !found; bit--) {
      line_level(PIN_DP, 0);
      line_drive(PIN_DP);
      line_level(PIN_DM, (KEY >> bit) & 1);
      wait_us(HALF_US);
      line_level(PIN_DP, 1); /* the chip reads D- here */
      wait_us(HALF_US);
      line_level(PIN_DP, 0); /* low before letting go, or a slow fall would look like extra clocks */
      found = chip_attached();
    }
    if (!found) wait_us(2 * HALF_US);
  }
  line_release(PIN_DP);
  line_release(PIN_DM);
  return found;
}

#ifndef KEY_TEST
#include <fcntl.h>
#include <sched.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <time.h>
#include <unistd.h>

static volatile uint32_t *gpio;
static volatile int stop;
static void on_signal(int s) { (void)s; stop = 1; }

void line_level(int pin, int high) { gpio[high ? 7 : 10] = 1u << pin; }
static void mode(int pin, uint32_t m) {
  int r = pin / 10, s = pin % 10 * 3;
  gpio[r] = (gpio[r] & ~(7u << s)) | (m << s);
}
void line_drive(int pin) { mode(pin, 1); }
void line_release(int pin) { mode(pin, 0); }
int line_read(int pin) { return (gpio[13] >> pin) & 1; }
uint32_t now_us(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (uint32_t)((uint64_t)t.tv_sec * 1000000u + (uint64_t)t.tv_nsec / 1000u);
}
void wait_us(uint32_t us) {
  uint32_t t = now_us();
  while (now_us() - t <= us) {}
}

/* Percentage of the time each wire is high, over a fifth of a second. */
static void listen_lines(int *dp, int *dm) {
  int p = 0, m = 0;
  for (int i = 0; i < 2000; i++) { p += line_read(PIN_DP); m += line_read(PIN_DM); wait_us(100); }
  *dp = p / 20; *dm = m / 20;
}

static int open_gpio(void) {
  char model[128] = "";
  FILE *f = fopen("/proc/device-tree/model", "r");
  if (f) { size_t n = fread(model, 1, sizeof model - 1, f); model[n] = 0; fclose(f); }
  printf("Board: %s\n", model[0] ? model : "unknown");
  if (strncmp(model, "Raspberry Pi", 12) || strstr(model, "Pi 5") || strstr(model, "Pi 500") || strstr(model, "Module 5")) {
    puts("This program only works on a Raspberry Pi before the Pi 5. Nothing was done.");
    return 0;
  }
  int fd = open("/dev/gpiomem", O_RDWR | O_SYNC);
  if (fd < 0) { perror("Can't open /dev/gpiomem"); return 0; }
  void *p = mmap(NULL, 4096, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
  close(fd);
  if (p == MAP_FAILED) { perror("Can't reach the pins"); return 0; }
  gpio = p;
  line_release(PIN_DP);
  line_release(PIN_DM);
  return 1;
}

int main(int argc, char **argv) {
  int dp, dm, seconds = argc > 2 ? atoi(argv[2]) : 10;
  int sending = argc > 1 && !strcmp(argv[1], "send");
  if (argc < 2 || (!sending && strcmp(argv[1], "check")) || seconds < 1 || seconds > 30) {
    puts("Use: ./usbkey check   or   sudo ./usbkey send [1 to 30 seconds]");
    return 2;
  }
  if (!open_gpio()) return 1;
  listen_lines(&dp, &dm);
  printf("D+ high %d%% of the time, D- high %d%%.\n", dp, dm);
  if (!sending) {
    if (dp > 80 && dm < 20) puts("The keypad is running and the wires are the right way round.");
    else if (dm > 80 && dp < 20) puts("D+ and D- look swapped. Swap the two wires on the Pi.");
    else if (dp < 5 && dm < 5) puts("Both wires are quiet: right if the keypad is unplugged, otherwise check the wiring.");
    else puts("Not what was expected. Don't send yet: check the wiring.");
    return 0;
  }
  if (dp > 5 || dm > 5) {
    puts("The wires aren't quiet. Unplug the USB-C end from the keypad and try again. Nothing was sent.");
    return 1;
  }
  signal(SIGINT, on_signal);
  signal(SIGTERM, on_signal);
  signal(SIGHUP, on_signal);
  struct sched_param top = { .sched_priority = 50 };
  if (mlockall(MCL_CURRENT | MCL_FUTURE) || sched_setscheduler(0, SCHED_FIFO, &top)) {
    puts("Run it with sudo, so that nothing interrupts the timing. Nothing was sent.");
    return 1;
  }
  printf("Sending for %d seconds. Plug the USB-C end into the keypad NOW.\n", seconds);
  fflush(stdout);
  int found = send_key((uint32_t)seconds * 1000000u, &stop);
  listen_lines(&dp, &dm);
  if (!found) { puts("The chip didn't answer. Unplug the keypad and try again."); return 1; }
  printf("D+ was pulled up, so sending stopped. D+ then stayed high %d%% of the time.\n", dp);
  puts("Look at the PC: success is a new drive called BD19 UBOOT1.00. Don't open or format it.");
  puts("If the PC shows the normal keypad instead, unplug it and try again.");
  return 0;
}
#endif

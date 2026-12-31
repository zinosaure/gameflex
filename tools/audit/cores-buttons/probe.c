// CE QU'UN CŒUR LIBRETRO DÉCLARE DE SES BOUTONS (SET_INPUT_DESCRIPTORS), sans rien jouer : le nom que sa console donne à chacun
// des boutons de libretro. Compilé et lancé par run.sh, un cœur à la fois.
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include <stdbool.h>
#include <stdint.h>
struct desc { unsigned port, device, index, id; const char *description; };
struct game { const char *path; const void *data; size_t size; const char *meta; };
struct sysinfo_ { const char *name, *version, *ext; bool need_fullpath, block_extract; };
struct var { const char *key, *value; };
struct logcb { void (*log)(int, const char *, ...); };
static const char *ids[] = {"B","Y","SELECT","START","UP","DOWN","LEFT","RIGHT","A","X","L","R","L2","R2","L3","R3"};
static void logger(int l, const char *f, ...) { (void)l; (void)f; }
static bool env(unsigned cmd, void *data) {
  switch (cmd & 0xffff) {
    case 9: case 31: case 30: *(const char **)data = "/tmp"; return true;
    case 10: return true;
    case 27: ((struct logcb *)data)->log = logger; return true;
    case 11: { const struct desc *d = data; for (; d->description; d++) if (d->port == 0) printf("  dev%u idx%u id%-2u %-6s -> %s\n", d->device, d->index, d->id, d->device == 1 && d->id < 16 ? ids[d->id] : "", d->description); return true; }
    case 15: ((struct var *)data)->value = NULL; return false;
    case 17: *(bool *)data = false; return true;
    case 3: *(bool *)data = true; return true;
    default: return false;
  }
}
static void video(const void *d, unsigned w, unsigned h, size_t p) { (void)d; (void)w; (void)h; (void)p; }
static void audio(int16_t l, int16_t r) { (void)l; (void)r; }
static size_t batch(const int16_t *d, size_t f) { (void)d; return f; }
static void poll_(void) {}
static int16_t state(unsigned a, unsigned b, unsigned c, unsigned d) { (void)a; (void)b; (void)c; (void)d; return 0; }
int main(int argc, char **argv) {
  setvbuf(stdout, NULL, _IONBF, 0);
  void *h = dlopen(argv[1], RTLD_NOW); if (!h) { printf("dlopen: %s\n", dlerror()); return 1; }
  #define S(n) void *n = dlsym(h, #n)
  S(retro_set_environment); S(retro_init); S(retro_get_system_info); S(retro_load_game); S(retro_set_video_refresh); S(retro_set_audio_sample); S(retro_set_audio_sample_batch); S(retro_set_input_poll); S(retro_set_input_state);
  ((void (*)(void *))retro_set_environment)(env); ((void (*)(void *))retro_set_video_refresh)(video); ((void (*)(void *))retro_set_audio_sample)(audio);
  ((void (*)(void *))retro_set_audio_sample_batch)(batch); ((void (*)(void *))retro_set_input_poll)(poll_); ((void (*)(void *))retro_set_input_state)(state);
  ((void (*)(void))retro_init)();
  struct sysinfo_ si = {0}; ((void (*)(struct sysinfo_ *))retro_get_system_info)(&si);
  printf("%s %s\n", si.name, si.version);
  if (argc > 2) {
    struct game g = { argv[2], NULL, 0, NULL };
    if (!si.need_fullpath) { FILE *f = fopen(argv[2], "rb"); if (f) { fseek(f, 0, SEEK_END); g.size = ftell(f); rewind(f); void *b = malloc(g.size); fread(b, 1, g.size, f); g.data = b; fclose(f); } }
    printf("load %d\n", ((bool (*)(struct game *))retro_load_game)(&g));
  }
  { S(retro_set_controller_port_device); ((void (*)(unsigned, unsigned))retro_set_controller_port_device)(0, 1); }
  fflush(stdout); _Exit(0);
}

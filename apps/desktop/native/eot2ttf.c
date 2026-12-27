/* eot2ttf in.eot out.ttf: unpacks a compressed web font with libeot. libeot's own program needs a Unix; this one doesn't. */
#include <stdio.h>
#include <stdlib.h>
#include <libeot/libeot.h>

int main(int argc, char **argv) {
  if (argc != 3) return 2;
  FILE *in = fopen(argv[1], "rb");
  if (!in || fseek(in, 0, SEEK_END)) return 1;
  long size = ftell(in);
  if (size <= 0 || size > 256L * 1024 * 1024) return 1;
  rewind(in);
  uint8_t *font = malloc((size_t)size);
  if (!font || fread(font, 1, (size_t)size, in) != (size_t)size) return 1;
  fclose(in);
  struct EOTMetadata about = {0};
  uint8_t *made = NULL;
  unsigned length = 0;
  enum EOTError result = EOT2ttf_buffer(font, (unsigned)size, &about, &made, &length);
  if (result != EOT_SUCCESS || !made || !length) {
    fprintf(stderr, "eot2ttf: error %d\n", (int)result);
    return 1;
  }
  FILE *out = fopen(argv[2], "wb");
  if (!out || fwrite(made, 1, length, out) != length || fclose(out)) return 1;
  return 0;
}

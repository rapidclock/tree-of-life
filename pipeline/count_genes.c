// Counts what Ensembl's comparison of genes says about every two genomes. Used by count_genes.py.
//
//   gcc -O2 -o count_genes count_genes.c
//   gzip -dc FILE.homologies.tsv.gz | ./count_genes 640        640: no file holds more genomes than this
//
// Each line that it reads is one pair of genes: gene, protein, genome, identity, kind, the same four for the other gene, and more. "Identity" is the share of
// the gene's protein, in percent, that is the same in the other one. For every two genomes it writes:
//   a, b       their names
//   once       pairs of genes that both genomes have exactly once (ortholog_one2one)
//   middle     the middle one of these pairs: the higher of the two identities, which is the one of the shorter protein
//   a_with     genes of a that have any counterpart in b
//   b_with     genes of b that have any counterpart in a
//   mean_a, mean_b   the average of each identity over the pairs in "once", to compare with Ensembl's own statistics
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { STEPS = 10001, NAMES = 1 << 16, GENES = 1 << 25, LONGEST = 1 << 16 };          // identities are counted in steps of 0.01%

typedef struct {
    uint32_t once, *at;             // at[x]: how many pairs have x hundredths of a percent
    double a, b;
} Pair;

static void stop(const char *why) {
    fprintf(stderr, "count_genes: %s\n", why);
    exit(1);
}

static void *room(size_t count, size_t size) {
    void *p = calloc(count, size);
    if (!p) stop("not enough memory");
    return p;
}

// Genomes by their names
static char **genome;
static int genomes, most, slot[NAMES];

static int genome_of(const char *name) {
    uint32_t h = 5381;
    for (const char *s = name; *s; s++) h = h * 33 + (unsigned char)*s;
    for (h %= NAMES; slot[h]; h = (h + 1) % NAMES)
        if (!strcmp(genome[slot[h] - 1], name)) return slot[h] - 1;
    if (genomes == most) stop("more genomes than expected");
    genome[genomes] = strdup(name);
    slot[h] = ++genomes;
    return genomes - 1;
}

// Genes by a 64-bit mark of genome and name. For each gene, one bit for every genome in which it has a counterpart.
static uint64_t *mark, *with;
static uint32_t *number, genes, space;
static uint16_t *home;
static int words;

static uint32_t gene_of(int g, const char *name) {
    uint64_t h = 1469598103934665603ULL ^ (uint64_t)(g + 1) * 0x9E3779B97F4A7C15ULL;
    for (const char *s = name; *s; s++) h = (h ^ (unsigned char)*s) * 1099511628211ULL;
    h = (h ^ h >> 32) * 0xff51afd7ed558ccdULL;
    h ^= h >> 33;
    if (!h) h = 1;
    uint32_t p = h % GENES;
    for (; mark[p]; p = (p + 1) % GENES)
        if (mark[p] == h) return number[p];
    if (genes > GENES / 4 * 3) stop("more genes than expected");
    if (genes == space) {
        space = space ? space * 2 : 1 << 20;
        home = realloc(home, space * sizeof *home);
        with = realloc(with, (size_t)space * words * 8);
        if (!home || !with) stop("not enough memory");
        memset(with + (size_t)genes * words, 0, (size_t)(space - genes) * words * 8);
    }
    mark[p] = h;
    number[p] = genes;
    home[genes] = g;
    return genes++;
}

static double middle(const Pair *p) {
    uint64_t low = (p->once - 1) / 2, high = p->once / 2, seen = 0;
    double first = -1;
    for (int x = 0; x < STEPS; x++) {
        seen += p->at[x];
        if (first < 0 && seen > low) first = x;
        if (seen > high) return (first + x) / 200;
    }
    return -1;
}

int main(int count, char **word) {
    most = count > 1 ? atoi(word[1]) : 640;
    words = (most + 63) / 64;
    genome = room(most, sizeof *genome);
    mark = room(GENES, sizeof *mark);
    number = room(GENES, sizeof *number);
    Pair **pair = room((size_t)most * most, sizeof *pair);
    static char line[LONGEST];
    setvbuf(stdin, NULL, _IOFBF, 1 << 22);
    while (fgets(line, sizeof line, stdin)) {
        char *c[10], *s = line;
        int n = 0;
        for (; n < 10 && s; n++) {
            c[n] = s;
            s = strchr(s, '\t');
            if (s) *s++ = 0;
        }
        if (n < 10 || strncmp(c[4], "ortholog", 8)) continue;         // the first line, and pairs of genes inside one genome
        int a = genome_of(c[2]), b = genome_of(c[7]);
        uint32_t x = gene_of(a, c[0]), y = gene_of(b, c[5]);
        with[(size_t)x * words + b / 64] |= 1ULL << b % 64;
        with[(size_t)y * words + a / 64] |= 1ULL << a % 64;
        if (strcmp(c[4], "ortholog_one2one")) continue;
        double of_a = strtod(c[3], NULL), of_b = strtod(c[8], NULL), higher = of_a > of_b ? of_a : of_b;
        int turned = a > b;
        Pair **p = &pair[turned ? (size_t)b * most + a : (size_t)a * most + b];
        if (!*p) {
            *p = room(1, sizeof **p);
            (*p)->at = room(STEPS, sizeof *(*p)->at);
        }
        (*p)->once++;
        (*p)->a += turned ? of_b : of_a;
        (*p)->b += turned ? of_a : of_b;
        (*p)->at[(int)(higher * 100 + .5)]++;
    }
    uint32_t *shared = room((size_t)most * most, sizeof *shared);
    for (uint32_t x = 0; x < genes; x++)
        for (int w = 0; w < words; w++)
            for (uint64_t bits = with[(size_t)x * words + w]; bits; bits &= bits - 1)
                shared[(size_t)home[x] * most + w * 64 + __builtin_ctzll(bits)]++;
    puts("a\tb\tonce\tmiddle\ta_with\tb_with\tmean_a\tmean_b");
    for (int a = 0; a < genomes; a++)
        for (int b = a; b < genomes; b++) {
            Pair *p = pair[(size_t)a * most + b];
            if (!p && !shared[(size_t)a * most + b]) continue;
            printf("%s\t%s\t%u\t%.3f\t%u\t%u\t%.4f\t%.4f\n", genome[a], genome[b], p ? p->once : 0, p ? middle(p) : 0, shared[(size_t)a * most + b], shared[(size_t)b * most + a],
                   p ? p->a / p->once : 0, p ? p->b / p->once : 0);
        }
    fprintf(stderr, "%d genomes, %u genes with a counterpart\n", genomes, genes);
    return 0;
}

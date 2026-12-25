// Text made of squares: web fonts do not load inside pictures on GitHub.
// The letters of a row stand side by side with an empty column between them. A row may go two squares below the line.
const ROWS = [
  ['ABCDEFGHIJKLM', `
 ###  ####   ###  ####  #### #####  ###  #   # ###   # #   # #     #   #
#   # #   # #   # #   # #    #     #   # #   #  #    # #  #  #     ## ##
#   # #   # #     #   # #    #     #     #   #  #    # # #   #     # # #
##### ####  #     #   # ###  ####  #  ## #####  #    # ##    #     # # #
#   # #   # #     #   # #    #     #   # #   #  #    # # #   #     #   #
#   # #   # #   # #   # #    #     #   # #   #  #    # #  #  #     #   #
#   # ####   ###  ####  #### #      #### #   # ### ##  #   # ##### #   #`],
  ['NOPQRSTUVWXYZ', `
#   #  ###  ####   ###  ####   #### ##### #   # #   # #   # #   # #   # #####
##  # #   # #   # #   # #   # #       #   #   # #   # #   # #   # #   #     #
# # # #   # #   # #   # #   # #       #   #   # #   # #   #  # #   # #     #
#  ## #   # ####  #   # ####   ###    #   #   # #   # # # #   #     #     #
#   # #   # #     # # # # #       #   #   #   # #   # # # #  # #    #    #
#   # #   # #     #  #  #  #      #   #   #   #  # #  ## ## #   #   #   #
#   #  ###  #      ## # #   # ####    #    ###    #   #   # #   #   #   #####`],
  ['abcdefghijklmn', `
      #              #         ##       #     #   # #    #
      #              #        #         #           #    #
 ###  ####   ###  ####  ###  ####  #### ####  #   # #  # # ####  ####
    # #   # #    #   # #   #  #   #   # #   # #   # # #  # # # # #   #
 #### #   # #    #   # #####  #   #   # #   # #   # ##   # # # # #   #
#   # #   # #    #   # #      #   #   # #   # #   # # #  # # # # #   #
 #### ####   ###  ####  ###   #    #### #   # #   # #  # # # # # #   #
                                      #           #
                                   ###          ##`],
  ['opqrstuvwxyz', `
                             #
                             #
 ###  ####   #### # ##  ### #### #   # #   # #   # #   # #   # ####
#   # #   # #   # ##   #     #   #   # #   # #   #  # #  #   #    #
#   # #   # #   # #     ##   #   #   # #   # # # #   #   #   #  ##
#   # #   # #   # #       #  #   #   #  # #  # # #  # #  #   # #
 ###  ####   #### #    ###    ##  ####   #    # #  #   #  #### ####
      #         #                                            #
      #         #                                         ###`],
  ['0123456789#%+-.', `
 ###   #   ###  ####     #  #####  ###  #####  ###   ###   # #  ##  #
#   # ##  #   #     #   ##  #     #         # #   # #   #  # #  ##  #
#  ##  #      #     #  # #  ####  #        #  #   # #   # #####    #    #
# # #  #     #   ###  #  #      # ####    #    ###   ####  # #    #     #   ###
##  #  #    #       # #####     # #   #   #   #   #     # #####  #    #####
#   #  #   #        #    #  #   # #   #   #   #   #     #  # #  #  ##   #
 ###  ### ##### ####     #   ###   ###    #    ###   ###   # #  #  ##   #       #`],
];

const GLYPHS = { ' ': Array(9).fill('   ') };
for (const [letters, art] of ROWS) {
  const lines = art.split('\n').slice(1), wide = Math.max(...lines.map(line => line.length));
  const rows = Array.from({ length: 9 }, (_, y) => (lines[y] ?? '').padEnd(wide + 1));
  let from = 0, letter = 0;
  for (let x = 0; x <= wide; x++) {
    if (rows.some(row => row[x] === '#')) continue;
    GLYPHS[letters[letter++]] = rows.map(row => row.slice(from, x));
    from = x + 1;
  }
}

export const canWrite = text => [...text].every(letter => letter in GLYPHS);

// The outline of a text, with its left upper corner at (left, top) and `dot` px per square.
export function write(text, left, top, dot) {
  let path = '', x = left;
  for (const letter of text) {
    GLYPHS[letter].forEach((row, y) => {
      for (const run of row.matchAll(/#+/g)) path += `M${x + run.index * dot} ${top + y * dot}h${run[0].length * dot}v${dot}h-${run[0].length * dot}z`;
    });
    x += (GLYPHS[letter][0].length + 1) * dot;
  }
  return { path, right: x - dot };
}

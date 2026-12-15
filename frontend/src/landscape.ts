export function mountains() {
  let seed = 550,
    rand = () => {
      seed = (1664525 * seed + 1013904223) >>> 0
      return seed / 4294967296
    }
  function ridge(pts: number[][], rough: number) {
    let out: number[][] = []
    function split(x: number, y: number, X: number, Y: number) {
      if (X - x < 1.2) {
        out.push([+x.toFixed(1), +y.toFixed(2)])
        return
      }
      let mid = (x + X) / 2,
        v = (y + Y) / 2 + (rand() - 0.5) * Math.pow(X - x, 0.73) * rough
      split(x, y, mid, v)
      split(mid, v, X, Y)
    }
    for (let j = 1; j < pts.length; j++) split(pts[j - 1][0], pts[j - 1][1], pts[j][0], pts[j][1])
    return out
  }
  let body = '',
    defs = ''
  let shapes = [
    [
      [0, 147],
      [285, 137],
      [366, 114],
      [423, 125],
      [489, 93],
      [552, 103],
      [634, 87],
      [673, 99],
      [751, 91],
      [880, 62],
      [1001, 89],
    ],
    [
      [0, 132],
      [192, 132],
      [312, 83],
      [365, 98],
      [395, 96],
      [421, 106],
      [495, 125],
      [576, 102],
      [640, 124],
      [727, 90],
      [798, 66],
      [866, 88],
      [983, 42],
      [1001, 50],
    ],
    [
      [0, 159],
      [219, 113],
      [286, 135],
      [333, 109],
      [375, 116],
      [427, 138],
      [481, 119],
      [560, 147],
      [644, 132],
      [684, 139],
      [756, 118],
      [823, 104],
      [919, 83],
      [1001, 107],
    ],
    [
      [0, 196],
      [259, 177],
      [312, 158],
      [409, 164],
      [485, 144],
      [548, 162],
      [614, 166],
      [686, 157],
      [764, 140],
      [834, 129],
      [926, 95],
      [966, 111],
      [1001, 97],
    ],
    [
      [0, 208],
      [420, 174],
      [512, 169],
      [570, 180],
      [649, 174],
      [694, 162],
      [733, 161],
      [806, 153],
      [860, 142],
      [913, 146],
      [967, 132],
      [1001, 130],
    ],
    [
      [0, 215],
      [614, 194],
      [679, 191],
      [764, 179],
      [829, 174],
      [895, 151],
      [923, 153],
      [983, 118],
      [1001, 118],
    ],
  ]
  shapes.forEach((arr, j) => {
    let r = ridge(arr, [0.93, 1.15, 0.82, 0.75, 0.54, 0.36][j]),
      cl = ['#bccff0', '#9ab7e3', '#719ed9', '#447ac6', '#2561b4', '#174991'][j]
    defs +=
      '<linearGradient id="mt' +
      j +
      '" x1="0" x2="0" y1="0" y2="1"><stop stop-color="' +
      cl +
      '"/><stop offset=".45" stop-color="' +
      cl +
      '" stop-opacity=".66"/><stop offset=".78" stop-color="#f6fcff" stop-opacity=".82"/></linearGradient>'
    body += '<path d="M' + r.join(' ') + 'L1000 260H0Z" fill="url(#mt' + j + ')" opacity=".92"/>'
    if (j >= 3) {
      let pine = ''
      r.filter(([x, y]) => x > 525 + j * 44).forEach(([x, y]) => {
        let h = (rand() ** 3 * 0.8 + 0.24) * (j == 5 ? 18 : j == 4 ? 8 : 4),
          w = h * 0.17
        pine +=
          'M' +
          x +
          ' ' +
          (y + 1) +
          'l' +
          (-w).toFixed(1) +
          ' 0 ' +
          w.toFixed(1) +
          ' ' +
          (-h).toFixed(1) +
          ' ' +
          w.toFixed(1) +
          ' ' +
          h.toFixed(1) +
          'Z'
      })
      body += '<path fill="' + cl + '" opacity=".77" d="' + pine + '"/>'
    }
  })
  let birds = [
    [544, 72, 1],
    [571, 64, 0.64],
    [517, 85, 0.46],
    [560, 86, 0.38],
    [588, 52, 0.47],
    [466, 66, 0.41],
  ]
    .map(
      ([x, y, s]) =>
        '<path transform="translate(' +
        x +
        ' ' +
        y +
        ') scale(' +
        s +
        ') rotate(-10)" d="M-9 -4Q-3 -3 0 1 3 -4 11 -4Q3 -2 0 3 -4 -2 -9 -4" fill="#445f84"/>'
    )
    .join('')
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 245" preserveAspectRatio="none"><defs>' +
    defs +
    '<linearGradient id="sky" x1=".8" x2=".72" y2=".5"><stop stop-color="#d7e7ff"/><stop offset=".68" stop-color="#edf6ff"/><stop offset="1" stop-color="#fff3e4"/></linearGradient><linearGradient id="sun" x1="0" x2="0" y2="1"><stop stop-color="#ffb178"/><stop offset="1" stop-color="#ffe7c2"/></linearGradient><radialGradient id="glow"><stop stop-color="#ffdfba"/><stop offset="1" stop-color="#fff7e1" stop-opacity="0"/></radialGradient><filter id="paper"><feTurbulence type="fractalNoise" baseFrequency=".78" numOctaves="3" stitchTiles="stitch"/></filter><linearGradient id="out" x1="0" x2="1" y1="0" y2="0"><stop offset=".06" stop-color="white"/><stop offset=".55" stop-color="white" stop-opacity="0"/></linearGradient><linearGradient id="foot" x1="0" x2="0" y2="1"><stop offset=".55" stop-color="white" stop-opacity="0"/><stop offset=".98" stop-color="white"/></linearGradient></defs><path fill="url(#sky)" d="M0 0H1000V245H0Z"/><ellipse cx="657" cy="86" rx="178" ry="100" fill="url(#glow)"/><circle cx="657" cy="77" r="25" fill="url(#sun)"/>' +
    body +
    birds +
    '<rect x="0" y="0" width="100%" height="100%" opacity=".12" filter="url(#paper)" style="mix-blend-mode:multiply"/><path d="M0 0H1000V245H0Z" fill="url(#out)"/><path d="M0 0H1000V245H0Z" fill="url(#foot)"/></svg>'
  )
}

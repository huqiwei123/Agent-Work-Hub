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
  const shapes = [
    { color: '#bccff0', rough: 0.93, trees: 0, points: [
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
    ] },
    { color: '#9ab7e3', rough: 1.15, trees: 0, points: [
      [0, 136],
      [192, 136],
      [312, 87],
      [365, 102],
      [395, 100],
      [421, 110],
      [495, 129],
      [576, 106],
      [640, 128],
      [727, 94],
      [798, 70],
      [866, 92],
      [983, 46],
      [1001, 54],
    ] },
    { color: '#719ed9', rough: 0.82, trees: 0, points: [
      [0, 199],
      [219, 153],
      [286, 175],
      [333, 149],
      [375, 156],
      [427, 178],
      [481, 159],
      [560, 187],
      [644, 172],
      [684, 179],
      [756, 158],
      [823, 144],
      [919, 123],
      [1001, 147],
    ] },
    { color: '#5084c9', rough: 0.75, trees: 4, points: [
      [0, 284],
      [259, 265],
      [312, 246],
      [409, 252],
      [485, 232],
      [548, 250],
      [614, 254],
      [686, 245],
      [764, 228],
      [834, 217],
      [926, 183],
      [966, 199],
      [1001, 185],
    ] },
    { color: '#326ab2', rough: 0.54, trees: 8, points: [
      [0, 353],
      [420, 319],
      [512, 314],
      [570, 325],
      [649, 319],
      [694, 307],
      [733, 306],
      [806, 298],
      [860, 287],
      [913, 291],
      [967, 277],
      [1001, 275],
    ] },
    { color: '#24518f', rough: 0.36, trees: 18, points: [
      [0, 431],
      [614, 410],
      [679, 407],
      [764, 395],
      [829, 390],
      [895, 367],
      [923, 369],
      [983, 334],
      [1001, 334],
    ] },
    { color: '#173e75', rough: 0.61, trees: 22, points: [
      [0, 348],
      [116, 376],
      [225, 430],
      [366, 459],
      [423, 483],
      [595, 490],
      [762, 448],
      [885, 397],
      [1001, 368],
    ] },
    { color: '#102f55', rough: 0.52, trees: 42, points: [
      [0, 496],
      [162, 514],
      [328, 555],
      [503, 564],
      [627, 545],
      [780, 486],
      [891, 468],
      [1001, 415],
    ] },
  ]
  shapes.forEach(({ color: cl, rough, trees, points }, j) => {
    const r = ridge(points, rough)
    defs +=
      '<linearGradient id="mt' +
      j +
      '" x1="0" x2="0" y1="0" y2="1"><stop stop-color="' +
      cl +
      '"/><stop offset=".45" stop-color="' +
      cl +
      '" stop-opacity=".66"/><stop offset="1" stop-color="' + (j < 6 ? '#f6fcff' : '#0d2647') + '"/></linearGradient>'
    body += '<path d="M' + r.join(' ') + 'L1000 610H0Z" fill="url(#mt' + j + ')" opacity=".92"/>'
    if (trees) {
      let pine = ''
      r.filter(([x]) => j >= 6 || x > 525 + j * 44).forEach(([x, y]) => {
        let h = (rand() ** 3 * 0.8 + 0.24) * trees,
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
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -64 1000 667">
    <defs>
      ${defs}
      <linearGradient id="sky" x1=".8" x2=".72" y2=".32">
        <stop stop-color="#bdd9fd"/><stop offset=".6" stop-color="#edf6ff"/><stop offset="1" stop-color="#fff3e4"/>
      </linearGradient>
      <linearGradient id="sun" x1="0" x2="0" y2="1">
        <stop stop-color="#ff9f60"/><stop offset="1" stop-color="#ffe7c2"/>
      </linearGradient>
      <radialGradient id="glow"><stop stop-color="#ffdfba"/><stop offset="1" stop-color="#fff7e1" stop-opacity="0"/></radialGradient>
      <filter id="paper"><feTurbulence type="fractalNoise" baseFrequency=".78" numOctaves="3" stitchTiles="stitch"/></filter>
    </defs>
    <path fill="url(#sky)" d="M0 -64H1000V604H0Z"/>
    <ellipse cx="657" cy="34" rx="210" ry="140" fill="url(#glow)"/>
    <circle cx="657" cy="10" r="28" fill="url(#sun)"/>
    ${body}<g transform="translate(0 -31)">${birds}</g>
    <rect y="-64" width="1000" height="667" opacity=".12" filter="url(#paper)" style="mix-blend-mode:multiply"/>
  </svg>`
}

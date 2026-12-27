// A narrow right-hand illustration leaves the text edge clear at any block height.
const drawings = {
  Abstract: `
    <g transform="rotate(-8 124 51)">
      <path opacity=".45" d="M86 70H76V13h53v7M94 78H84V21h53v7"/>
      <rect x="93" y="28" width="54" height="60" rx="5"/>
      <path stroke-width="5" d="M104 41h17"/>
      <path d="M104 54h31m-31 9h31m-31 9h20"/>
    </g>
    <path opacity=".5" d="M53 49h13M43 57h23m-8 8h8M153 14v10m-5-5h10"/>`,
  Note: `
    <path opacity=".45" d="M42 55h38M30 67h46M52 79h83"/>
    <g transform="rotate(38 117 46)">
      <path d="M108 62V10a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v52l-9 17zM108 19h18M108 60l5-3 4 3 4-3 5 3M117 20v39"/>
      <path stroke-width="4" d="M115 73h4"/>
    </g>
    <path d="M78 86q13-11 21-3t15-1" />`,
  Info: `
    <circle cx="119" cy="50" r="31"/>
    <path opacity=".45" d="M83 32a40 40 0 0 1 62-12m11 46a40 40 0 0 1-55 20M53 48h18m-28 9h36m-18 9h13"/>
    <circle cx="119" cy="36" r="3.5" fill="currentColor" stroke="none"/>
    <path stroke-width="5" d="M114 48h5v17m-6 0h12"/>`,
  Todo: `
    <g transform="rotate(6 114 50)">
      <rect x="82" y="16" width="69" height="70" rx="7"/>
      <path d="M94 31l3 3 6-7m-9 22 3 3 6-7M94 63h9v9h-9zM113 31h26m-26 18h21"/>
      <path opacity=".5" d="M113 67h18"/>
    </g>
    <path opacity=".4" d="M49 41h23M58 50h13M64 59h6"/>`,
  Tip: `
    <path d="M110 71c0-13-15-16-15-32a25 25 0 0 1 50 0c0 16-15 19-15 32zM111 79h18m-14 7h10"/>
    <path d="M120 70V48l-8-8m8 8 8-8M120 6V1M86 38H74m80 0h12M95 14l-7-7m57 7 7-7M90 59l-7 6m67-6 7 6"/>
    <path opacity=".45" d="M57 48v13m-6.5-6.5h13M72 15v7m-3.5-3.5h7"/>`,
  Success: `
    <path opacity=".65" d="M103 61 91 88l14-5 6 10 9-25 10 25 6-10 14 5-13-27"/>
    <circle cx="120" cy="41" r="28"/>
    <path stroke-width="5" d="m106 41 9 9 18-19"/>
    <path d="M67 19v12m-6-6h12m85 30v10m-5-5h10M79 56l-8 6m-20-9-5-4M154 19l7-6"/>`,
  Question: `
    <path d="M99 17h41q16 0 16 16v24q0 16-16 16h-25L94 87l3-14q-14-2-14-16V33q0-16 16-16z"/>
    <path stroke-width="4" d="M110 37q1-9 10-9c13 0 13 13 4 17q-5 2-5 7m0 9v.1"/>
    <path opacity=".45" d="M66 37q-8 0-8 8v18l-12 9h17q9 0 9-8m-24-7H35"/>`,
  Warning: `
    <path opacity=".48" d="M35 76l8-14m3 14 8-14m3 14 8-14m3 14 8-14M164 76l8-14m3 14 8-14"/>
    <path d="M114 20q5-9 10 0l32 55q4 7-5 7H87q-9 0-5-7z"/>
    <path stroke-width="5" d="M119 38v18m0 12v.2"/>
    <path d="m90 31-10-5m18-5-5-10m55 20 10-5m-18-5 5-10"/>`,
  Failure: `
    <circle cx="120" cy="50" r="29"/>
    <path stroke-width="5" d="m110 40 20 20m0-20-20 20"/>
    <path opacity=".48" stroke-dasharray="5 7" d="M32 70h41q6-52 40-58a39 39 0 0 1 40 58"/>
    <path d="m58 47-8-4m16-10-3-7m85 58 7 5m8-17 9 2"/>`,
  Danger: `
    <path d="M111 11h34l-21 29h21l-42 49 9-35H93z" fill="currentColor" fill-opacity=".15"/>
    <path opacity=".55" d="m49 33 12 17-12 17m15-34 12 17-12 17m91-34 12 17-12 17"/>
    <path opacity=".35" d="M87 15H58m78 68h25"/>`,
  Bug: `
    <path opacity=".45" d="M33 37h24l11 11h10M48 72h17l8-8h9m70-2h9l9 9h10"/>
    <g transform="rotate(10 118 50)">
      <rect x="98" y="32" width="40" height="48" rx="19"/>
      <path d="M106 35v-6a12 12 0 0 1 24 0v6M110 20l-7-8m23 8 7-8m-15 36v32M98 48h40m-38-7-9-4-4-10m49 14 9-4 4-10M98 56H85m53 0h13m-50 12-10 5-3 10m47-15 10 5 3 10"/>
    </g>`,
  Example: `
    <g transform="rotate(-5 113 50)">
      <rect x="75" y="19" width="80" height="62" rx="6"/>
      <path d="M75 33h80M85 26h.1m7 0h.1m7 0h.1"/>
      <path stroke-width="3" d="m103 47-11 10 11 10m24-20 11 10-11 10m-8-24-9 28"/>
    </g>
    <path opacity=".5" d="M42 44h20M32 54h30m-10 10h10"/>`,
  Quote: `
    <g fill="currentColor" fill-opacity=".14">
      <path d="M85 68V52q0-21 24-26v9q-13 5-12 16h13v17z"/>
      <path d="M122 68V52q0-21 24-26v9q-13 5-12 16h13v17z"/>
    </g>
    <path opacity=".45" d="M37 42h33m-50 9h45m-17 9h17M85 81h62"/>`,
}

export function illustration(name: string, color: string) {
  const paths = drawings[name as keyof typeof drawings]
  if (!Object.hasOwn(drawings, name)) return 'none'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" color="${color}">
    <g stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none">${paths}</g></svg>`
  return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")'
}

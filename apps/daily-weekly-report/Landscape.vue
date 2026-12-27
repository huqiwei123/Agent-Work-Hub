<template>
  <svg class="land" viewBox="0 0 420 145" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
    <defs>
      <linearGradient id="wr-mist" x2="0" y2="1">
        <stop stop-color="currentColor" stop-opacity=".7"/><stop offset="1" stop-color="currentColor" stop-opacity=".04"/>
      </linearGradient>
      <linearGradient id="wr-fade">
        <stop stop-opacity="0" stop-color="white"/><stop offset=".54" stop-color="white"/>
      </linearGradient>
      <mask id="wr-fog"><path fill="url(#wr-fade)" d="M0 0H420V145H0Z"/></mask>
    </defs>
    <g mask="url(#wr-fog)">
      <circle cx="287" cy="50" r="22" fill="#f3b862" opacity=".88"/>
      <path fill="currentColor" opacity=".1" d="M0 80L84 61l23 6 33-15 10 1 24-13 32 19 12-4 27 11 52-11 63-29 20 7 19-13 21 4v85H0Z"/>
      <path fill="url(#wr-mist)" opacity=".45" d="M4 89L42 72l46 4 48-12 16-6 25 10 23-7 29 5 17-5 39 11 19-7 16-4 12-6 26-6 32-15 30 6v67H4Z"/>
      <path fill="url(#wr-mist)" opacity=".57" d="M0 70l56-23 31 13 22 4 28 12 13-1 23 10 17-4 25 6 22 3 16 6 38 9H0Z"/>
      <path fill="url(#wr-mist)" opacity=".87" d="M420 49l-27 7-12 8-25 4-11 7-20 1-15 8-28 4-28 10-47 9-52 3h265Z"/>
      <path fill="currentColor" opacity=".08" d="M0 106H420v39H0Z"/>
      <path fill="none" stroke="currentColor" opacity=".28" stroke-linecap="round" d="M115 110h119m7 0h20m-80 5h29m5 3h40m12-6h56m-147 10h48m-5 7h62m-38 5h18m26-15h55m-55 15h26m-171-25h31"/>
      <g fill="currentColor">
        <path opacity=".8" d="M420 79l-19 8-18 2-9 4-14 2-17 8-54 4 37 2 72 2 22 2Z"/>
        <defs><path id="wr-pine" d="M0 0l4 11-2-1 4 9-3-1 5 10H1v5h-2v-5h-7l5-10-3 1 4-9-2 1Z"/></defs>
        <g opacity=".85"><use href="#wr-pine" transform="translate(398 53) scale(1.15)"/><use href="#wr-pine" transform="translate(385 66) scale(.88)"/><use href="#wr-pine" transform="translate(376 78) scale(.57)"/><use href="#wr-pine" transform="translate(361 83) scale(.5)"/><use href="#wr-pine" transform="translate(408 63) scale(.92)"/></g>
        <path d="M231 117q15 2 29-1l-4 4h-20Z"/><path d="M247 116l1-17 8 15Z"/>
      </g>
      <path fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" d="M191 31q6-1 9 4 2-6 9-7m2 12q4-1 6 2 2-4 6-4m-1-16q3-1 5 2 2-3 5-4"/>
    </g>
  </svg>
</template>

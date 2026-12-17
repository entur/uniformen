// The flags keep their colours in every colour mode. Each flag is 14x10, placed in a
// 16x16 frame.

/** Norwegian flag for Norsk bokmål and Norsk nynorsk in the settings dialog. */
export const NorwayFlagIcon = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 16 16"
    width="1rem"
    height="1rem"
    xmlns="http://www.w3.org/2000/svg"
  >
    <g transform="translate(1 3)">
      <path fill="#D80027" d="M0 10H14V0H0V10Z" />
      <path fill="white" d="M4.16 0V3.696H0V6.304H4.16V10H6.594V6.304H14V3.696H6.594V0H4.16Z" />
      <path
        fill="#0052B4"
        d="M4.768 0V4.348H0V5.652H4.768V10H5.986V5.652H14V4.348H5.986V0H4.768Z"
      />
    </g>
  </svg>
);

/** British flag for English in the settings dialog. */
export const UkFlagIcon = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 16 16"
    width="1rem"
    height="1rem"
    xmlns="http://www.w3.org/2000/svg"
  >
    <g transform="translate(1 3)">
      <path fill="white" d="M14 0H0V10H14V0Z" />
      <path
        fill="#0052B4"
        d="M0 6.286V9.322L3.935 6.286H0ZM1.734 10H5.724V6.926L1.734 10ZM8.274 10H12.264L8.274 6.926V10ZM10.063 6.286L14 9.322V6.286H10.063ZM10.063 3.713V3.715H14V0.677L10.063 3.713ZM8.274 0V3.075L12.264 0H8.274ZM0 3.715H3.935V3.713L0 0.677V3.715ZM1.734 0L5.724 3.075V0H1.734Z"
      />
      <path
        fill="#D80027"
        d="M4.81 6.286L0 9.999H0.582L5.4 6.286H4.81ZM8.599 6.286L13.417 9.999H14L9.189 6.286H8.599ZM13.417 0L8.599 3.713H9.189L14 0H13.417ZM0 0L4.81 3.713H5.399L0.581 0H0ZM14 4.348H7.652V0H6.348V4.348H0V5.653H6.348V10H7.652V5.653H14V4.348Z"
      />
    </g>
  </svg>
);

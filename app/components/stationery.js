/* Sign-in stationery. Address the letter locally as the reader types. */
(function () {
  "use strict";
  window.StateGovLetter = function (mount, mark, name) {
    const today = new Intl.DateTimeFormat("en-US", {
      month: "short", day: "2-digit", year: "numeric", timeZone: "America/Chicago",
    }).format(new Date()).replace(",", "").toUpperCase();
    mount.innerHTML = `<div class="sg-letter" aria-hidden="true" data-ui>
      <div class="sg-stationery">
        <span class="sg-letter-sign">${mark}<b>StateGov</b></span>
        <div class="sg-postage">
          <div class="sg-stamp"><span>Arkansas</span><div></div><small>State Capitol</small></div>
          <svg viewBox="0 0 240 122" class="sg-cancel" fill="none" stroke="currentColor" stroke-width="2">
            <defs>
              <path id="sg-lr-city" d="M19 61a42 42 0 1 1 84 0"/>
              <path id="sg-lr-state" d="M10 61a51 51 0 0 0 102 0"/>
            </defs>
            <circle cx="61" cy="61" r="58"/><circle cx="61" cy="61" r="37"/>
            <path d="M26 49H96M26 73H96"/>
            <g stroke="none" fill="currentColor" text-anchor="middle">
              <text><textPath href="#sg-lr-city" startOffset="50%">LITTLE ROCK</textPath></text>
              <text><textPath href="#sg-lr-state" startOffset="50%">ARKANSAS</textPath></text>
              <text x="61" y="65" class="sg-cancel-date">${today}</text>
              <circle cx="14" cy="61" r="2.5"/><circle cx="108" cy="61" r="2.5"/>
            </g>
            <g stroke-linecap="round">${[38, 54, 70, 86].map(y => `<path d="M125 ${y}q14-10 28 0t28 0t28 0t28 0"/>`).join("")}</g>
          </svg>
        </div>
        <div class="sg-letter-for"><span></span></div>
        <div class="sg-letter-rule"></div>
      </div>
    </div>`;
    const line = mount.querySelector(".sg-letter-for span");
    function address(value) {
      const label = String(value || "").trim();
      line.textContent = label && !label.includes("@") ? label : "Welcome to StateGov";
    }
    address(name);
    return address;
  };
})();

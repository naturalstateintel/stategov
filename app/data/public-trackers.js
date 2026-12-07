/* Outreach selections. Positions belong to the sample tracker. Every legislative fact
   is resolved by session and number from the loaded public record. */
window.SG_PUBLIC_PRESETS = {
  municipal: {
    organization: "Sample Municipal Association",
    title: "Arkansas Municipal Policy Tracker",
    categories: [
      { name: "Municipal Finance & Taxes", short: "Finance", picks: [
        ["2026F:HB1103", "Monitor"], ["2026F:HB1052", "Support"], ["2026S1:HB1001", "Monitor"]] },
      { name: "Infrastructure & Utilities", short: "Infrastructure", picks: [
        ["2026F:HB1020", "Support"], ["2026F:HR1012", "Monitor"]] },
      { name: "Public Safety & Courts", short: "Public safety", picks: [
        ["2026F:HB1048", "Support"], ["2026F:SB31", "Monitor"]] },
      { name: "Land Use & Local Control", short: "Land use", picks: [
        ["2027R:SB3", "Oppose"], ["2026F:HR1013", "Monitor"]] },
    ],
  },
  county: {
    organization: "Sample County Association",
    title: "Arkansas County Government Tracker",
    categories: [
      { name: "County Finance & Quorum Courts", short: "Finance", picks: [
        ["2027R:SB6", "Support"], ["2026F:HB1052", "Support"]] },
      { name: "Roads, Bridges & Facilities", short: "Roads & facilities", picks: [
        ["2026F:HB1020", "Support"], ["2026F:HB1029", "Monitor"]] },
      { name: "Justice & Detention", short: "Justice", picks: [
        ["2027R:SB3", "Oppose"], ["2026F:HB1011", "Monitor"]] },
      { name: "Elections & Administration", short: "Elections", picks: [
        ["2026F:HB1037", "Monitor"], ["2026F:SB56", "Support"]] },
    ],
  },
  business: {
    organization: "Sample Business Association",
    title: "Arkansas Business & Commerce Tracker",
    categories: [
      { name: "Taxation & Economic Development", short: "Taxation", picks: [
        ["2027R:SB2", "Oppose"], ["2026S1:HB1001", "Support"]] },
      { name: "Workforce & Regulation", short: "Workforce", picks: [
        ["2026F:SB10", "Support"], ["2026F:SB68", "Monitor"]] },
      { name: "Energy & Utilities", short: "Energy", picks: [
        ["2026F:HR1012", "Monitor"], ["2026F:HR1009", "Oppose"]] },
      { name: "Healthcare & Insurance", short: "Healthcare", picks: [
        ["2026F:SB7", "Monitor"], ["2026F:SB4", "Support"]] },
    ],
  },
};

/* Digests of the checked-in Arkansas bill text (data/billtext/<session>/<bill>.js).
   A new version drops the digest until its text has been reviewed. */
window.SG_PUBLIC_DIGESTS = {
  "2026F:HB1103": { versions: 2, text: "Sets the homestead property tax credit at $675 for assessment years beginning January 1, 2026." },
  "2026F:HB1052": { versions: 2, text: "Authorizes the state treasurer to distribute general and special revenues through the Municipal Aid Fund and County Aid Fund for the fiscal year ending June 30, 2027." },
  "2026F:HB1020": { versions: 2, text: "Funds the Department of Transportation for fiscal 2027. Sets staffing limits and salary ceilings for the State Highway Commission to use when setting pay." },
  "2026F:HR1012": { versions: 1, text: "Requests permission to introduce a bill on digital mining. The proposed bill would let regulators halt operations that threaten the electrical grid or use excessive water." },
  "2026F:HB1048": { versions: 2, text: "Appropriates $310,000 each for emergency medical services and local law enforcement expenses from the first responder safety fund for fiscal 2027." },
  "2026F:SB31": { versions: 2, text: "Funds the Administrative Office of the Courts for fiscal 2027 and establishes staff positions for court administration, interpreter services and judicial education." },
  "2027R:SB3": { versions: 1, text: "Would prohibit detention and correctional facilities on roughly 815 acres bought by the state in 2024. Owners would have to record the restriction against the property, including any parcels later divided from it." },
  "2026F:HR1013": { versions: 1, text: "Requests permission to introduce changes to the Arkansas Data Centers Act. The proposed bill would change requirements for digital asset mining and local authority over commercial and home mining." },
  "2027R:SB6": { versions: 1, text: "Would establish the Bring It Home Fund. When the fund reaches $150 million, each county would receive $2 million, with 75% reserved for infrastructure, equipment, law enforcement or debt service." },
  "2026F:HB1029": { versions: 2, text: "Authorizes the state treasurer to pay debt service and operating expenses for eligible publicly owned tourist meeting and entertainment facilities in fiscal 2027." },
  "2026F:HB1011": { versions: 2, text: "Funds the Division of Correction for fiscal 2027 and establishes staffing limits for shared services, including finance, legal counsel and investigations." },
  "2026F:HB1037": { versions: 2, text: "Funds the State Board of Election Commissioners for fiscal 2027. Authorizes regular staff and up to 20 temporary or part-time employees." },
  "2026F:SB56": { versions: 2, text: "Funds continuing education for local officials in fiscal 2027, including separate programs for county clerks, circuit clerks and county treasurers." },
  "2027R:SB2": { versions: 1, text: "Would repeal the Generating Arkansas Jobs Act of 2025 and change the rules for utility construction certificates and electric cooperative rate proceedings." },
  "2026F:SB10": { versions: 2, text: "Funds the Division of Workforce Services for fiscal 2027 and sets maximum staffing for its operations, including financial services, program administration and procurement." },
  "2026F:SB68": { versions: 2, text: "Carries forward two workforce development appropriations from the Skills Development Fund, capped at $28 million and $40 million. Eligible costs include equipment, grants and operating expenses." },
  "2026F:HR1009": { versions: 1, text: "Requests permission to introduce an annual fee on extraordinary electricity use by digital asset mining businesses. The proposed bill would assign collection and monitoring to the Department of Energy and Environment." },
  "2026F:SB7": { versions: 2, text: "Funds the State Insurance Department for fiscal 2027. Establishes staffing for insurance examinations, financial analysis, public employee claims and other operations." },
  "2026F:SB4": { versions: 2, text: "Appropriates operating funds for health licensing boards for fiscal 2027, including the boards responsible for acupuncture, substance abuse counselors and athletic training." },
};

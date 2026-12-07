/* The old client report links. W57A (Tal, Dec 1): StateGov has one kind of list, the watch list, and one place for
   reports, #/reports. There are no clients, so every old client report address lands in Reports:
   #/report, #/report/:id, #/report?client=<id> and #/reports/client/:id all go to #/reports. */
(function () {
  "use strict";
  const SG = window.SG;
  SG.surface("report", {
    routes: ["/report", "/report/:id", "/reports/client/:id"],
    render() {
      location.replace("#/reports");
      return { title: "Reports", tab: "reports" };
    },
  });
})();

// Part 61 (D201): the Site360 study workspace URL, /site360/studies/<uuid>/<panel>. It renders the same Site360
// shell as /site360, which reads the study and the page from the address bar.
import Site360Page from "../../../page";

export default function Site360StudyWorkspace() {
  return <Site360Page />;
}

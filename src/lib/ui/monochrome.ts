import { monochromeMatrix } from "../domain/monochrome";

const FILTER_ID = "penyotter-monochrome";

/**
 * 画面全体（写真・アイコン・絵文字も）に 1 色のフィルタをかける。null で外す。
 * showModal で開くダイアログは最上層に描かれて html のフィルタがかからないので、`dialog` にも同じフィルタをかける。
 */
export function applyMonochromeFilter(rgb: number | null) {
  const root = document.documentElement;
  if (rgb === null) {
    root.classList.remove("monochrome");
    return;
  }
  let svg = document.getElementById(`${FILTER_ID}-svg`) as SVGSVGElement | null;
  if (!svg) {
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.id = `${FILTER_ID}-svg`;
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("style", "position:absolute;width:0;height:0;overflow:hidden");
    svg.innerHTML = `<filter id="${FILTER_ID}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" /></filter>`;
    document.body.appendChild(svg);
  }
  svg.querySelector("feColorMatrix")!.setAttribute("values", monochromeMatrix(rgb));
  root.classList.add("monochrome");
}

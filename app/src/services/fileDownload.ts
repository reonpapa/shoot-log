/** 生成したファイルを端末へ保存する。共有シートを使わない環境向け。 */
export function downloadGeneratedFile(file: File): void {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.name;
  anchor.rel = "noopener";
  // 一部のブラウザは、DOMに無いリンクや早すぎるrevokeでダウンロードを取りこぼす。
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** 共有シートへ渡す。iOSなど、ダウンロードが扱いづらい環境向け。 */
export async function shareGeneratedFile(file: File): Promise<void> {
  await navigator.share({ files: [file], title: file.name });
}

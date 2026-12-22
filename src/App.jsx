import EditorApp from "./components/EditorApp";
import GalleryViewer from "./components/GalleryViewer";

export default function App() {
  const pathname = window.location.pathname;

  if (pathname === "/gallery" || pathname.startsWith("/gallery/")) {
    const slug = decodeURIComponent(
      pathname.replace(/^\/gallery\/?/, "").replace(/\/+$/, "")
    );
    return <GalleryViewer slug={slug} />;
  }

  return <EditorApp />;
}

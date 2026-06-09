import {useState, useRef, useEffect, useCallback} from "react";

const formatTime = (s) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, "0")}`;
};

export default function VideoSegmentSelector() {
    const videoRef = useRef(null);
    const canvasRef = useRef(null);
    const overlayRef = useRef(null);
    const drawStateRef = useRef({isDrawing: false, start: null, current: null});

    const [isPaused, setIsPaused] = useState(true);
    const [progress, setProgress] = useState(0);
    const [duration, setDuration] = useState(0);
    const [currentTime, setCurrentTime] = useState(0);
    const [selection, setSelection] = useState(null); // { x, y, w, h } normalized 0-1
    const [videoSrc, setVideoSrc] = useState(null);
    const [videoSize, setVideoSize] = useState({w: 0, h: 0});
    const [mode, setMode] = useState("idle"); // idle | drawing | done

    // Draw video frame onto canvas continuously when paused
    const drawFrame = useCallback(() => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!canvas || !video) return;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    }, []);

    // Draw selection rectangle on overlay canvas
    const drawSelection = useCallback((sel) => {
        const overlay = overlayRef.current;
        if (!overlay) return;
        const ctx = overlay.getContext("2d");
        ctx.clearRect(0, 0, overlay.width, overlay.height);
        if (!sel) return;

        const {x, y, w, h} = sel;
        const px = x * overlay.width;
        const py = y * overlay.height;
        const pw = w * overlay.width;
        const ph = h * overlay.height;

        // Dimming outside selection
        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.fillRect(0, 0, overlay.width, overlay.height);
        ctx.clearRect(px, py, pw, ph);

        // Selection border
        ctx.strokeStyle = "#60d9a0";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 3]);
        ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
        ctx.setLineDash([]);

        // Corner handles
        const handleSize = 8;
        ctx.fillStyle = "#60d9a0";
        [[px, py], [px + pw, py], [px, py + ph], [px + pw, py + ph]].forEach(([hx, hy]) => {
            ctx.fillRect(hx - handleSize / 2, hy - handleSize / 2, handleSize, handleSize);
        });

        // Dimensions label
        const pw_px = Math.abs(Math.round(w * videoSize.w));
        const ph_px = Math.abs(Math.round(h * videoSize.h));
        const label = `${pw_px} × ${ph_px}`;
        ctx.font = "bold 12px monospace";
        const tw = ctx.measureText(label).width;
        const lx = Math.min(px + pw / 2 - tw / 2, overlay.width - tw - 8);
        const ly = py - 10 > 16 ? py - 10 : py + ph + 20;
        ctx.fillStyle = "rgba(0,0,0,0.7)";
        ctx.fillRect(lx - 6, ly - 14, tw + 12, 20);
        ctx.fillStyle = "#60d9a0";
        ctx.fillText(label, lx, ly);
    }, [videoSize]);

    // Video event handlers
    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;

        const onTimeUpdate = () => {
            setCurrentTime(video.currentTime);
            setProgress(video.duration ? video.currentTime / video.duration : 0);
        };
        const onLoadedMetadata = () => {
            setDuration(video.duration);
            setVideoSize({w: video.videoWidth, h: video.videoHeight});
        };
        const onPlay = () => setIsPaused(false);
        const onPause = () => {
            setIsPaused(true);
            drawFrame();
        };

        video.addEventListener("timeupdate", onTimeUpdate);
        video.addEventListener("loadedmetadata", onLoadedMetadata);
        video.addEventListener("play", onPlay);
        video.addEventListener("pause", onPause);
        return () => {
            video.removeEventListener("timeupdate", onTimeUpdate);
            video.removeEventListener("loadedmetadata", onLoadedMetadata);
            video.removeEventListener("play", onPlay);
            video.removeEventListener("pause", onPause);
        };
    }, [drawFrame]);

    // Sync canvas size to container
    useEffect(() => {
        const canvas = canvasRef.current;
        const overlay = overlayRef.current;
        const video = videoRef.current;
        if (!canvas || !overlay || !video || !videoSrc) return;

        const resync = () => {
            const rect = canvas.parentElement.getBoundingClientRect();
            canvas.width = rect.width;
            canvas.height = rect.height;
            overlay.width = rect.width;
            overlay.height = rect.height;
            if (isPaused) drawFrame();
        };

        const ro = new ResizeObserver(resync);
        ro.observe(canvas.parentElement);
        resync();
        return () => ro.disconnect();
    }, [videoSrc, isPaused, drawFrame]);

    // Redraw selection whenever it changes
    useEffect(() => {
        drawSelection(selection);
    }, [selection, drawSelection]);

    // Mouse handlers for drawing on overlay
    const getRelPos = (e) => {
        const rect = overlayRef.current.getBoundingClientRect();
        return {
            x: (e.clientX - rect.left) / rect.width,
            y: (e.clientY - rect.top) / rect.height,
        };
    };

    const onMouseDown = (e) => {
        if (!isPaused || !videoSrc) return;
        e.preventDefault();
        const pos = getRelPos(e);
        drawStateRef.current = {isDrawing: true, start: pos, current: pos};
        setMode("drawing");
        setSelection(null);
        drawSelection(null);
    };

    const onMouseMove = (e) => {
        if (!drawStateRef.current.isDrawing) return;
        e.preventDefault();
        const pos = getRelPos(e);
        drawStateRef.current.current = pos;
        const {start} = drawStateRef.current;
        const sel = {
            x: Math.min(start.x, pos.x),
            y: Math.min(start.y, pos.y),
            w: Math.abs(pos.x - start.x),
            h: Math.abs(pos.y - start.y),
        };
        drawFrame();
        setSelection(sel);
    };

    const onMouseUp = (e) => {
        if (!drawStateRef.current.isDrawing) return;
        drawStateRef.current.isDrawing = false;
        const sel = selection;
        if (sel && sel.w > 0.01 && sel.h > 0.01) {
            setMode("done");
        } else {
            setSelection(null);
            setMode("idle");
        }
    };

    const handleFileChange = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const url = URL.createObjectURL(file);
        setVideoSrc(url);
        setSelection(null);
        setMode("idle");
        setProgress(0);
        setCurrentTime(0);
    };

    const handlePlayPause = () => {
        const video = videoRef.current;
        if (!video || !videoSrc) return;
        if (video.paused) {
            video.play();
            setSelection(null);
            setMode("idle");
            drawSelection(null);
        } else {
            video.pause();
        }
    };

    const handleSeek = (e) => {
        const video = videoRef.current;
        if (!video) return;
        const t = parseFloat(e.target.value) * duration;
        video.currentTime = t;
    };

    const handleClearSelection = () => {
        setSelection(null);
        setMode("idle");
        drawSelection(null);
    };

    const selectionPx = selection && videoSize.w
        ? {
            x: Math.round(selection.x * videoSize.w),
            y: Math.round(selection.y * videoSize.h),
            w: Math.round(selection.w * videoSize.w),
            h: Math.round(selection.h * videoSize.h),
        }
        : null;

    const handleAnalysis = () => {
        console.log("Analysis");
        const video = videoRef.current.currentTime;
        console.log("video time: ", video);
        console.log("video selection: ", selection);

    }

    return (
        <div style={{
            fontFamily: "'IBM Plex Mono', monospace",
            background: "#0d0d10",
            minHeight: "100vh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "2rem 1rem",
            color: "#c8c8d0",
        }}>
            <style>{`
        @import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        .vsb { background: #1a1a20; border: 1px solid #2a2a35; border-radius: 6px; }
        .ctrl-btn {
          background: #1e1e28; border: 1px solid #33334a; border-radius: 4px;
          color: #c8c8d0; cursor: pointer; padding: 6px 14px; font-family: inherit;
          font-size: 12px; letter-spacing: 0.04em; transition: background 0.15s, border-color 0.15s;
        }
        .ctrl-btn:hover { background: #26262f; border-color: #4a4a60; }
        .ctrl-btn:active { background: #1a1a24; }
        .ctrl-btn.primary { border-color: #3a7a5a; color: #60d9a0; }
        .ctrl-btn.primary:hover { background: #1e2e28; border-color: #60d9a0; }
        .ctrl-btn.danger { border-color: #6a3a3a; color: #e07070; }
        .ctrl-btn.danger:hover { background: #2e1e1e; }
        input[type=range] {
          -webkit-appearance: none; appearance: none; height: 3px;
          background: #2a2a35; border-radius: 2px; outline: none; cursor: pointer;
        }
        input[type=range]::-webkit-slider-thumb {
          -webkit-appearance: none; width: 12px; height: 12px;
          border-radius: 50%; background: #60d9a0; cursor: pointer;
        }
        .upload-label {
          display: inline-flex; align-items: center; gap: 8px;
          cursor: pointer; padding: 8px 16px; border: 1px dashed #3a3a50;
          border-radius: 6px; font-size: 12px; color: #7070a0;
          transition: all 0.2s;
        }
        .upload-label:hover { border-color: #60d9a0; color: #60d9a0; }
        .tag {
          display: inline-block; padding: 2px 8px; border-radius: 3px;
          font-size: 11px; letter-spacing: 0.05em;
        }
      `}</style>

            <div style={{width: "100%", maxWidth: 860}}>
                {/* Header */}
                <div style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginBottom: "1.5rem"
                }}>
                    <div>
                        <div style={{fontSize: 11, letterSpacing: "0.12em", color: "#5050a0", marginBottom: 4}}>SEGMENT
                            SELECTOR
                        </div>
                        <h1 style={{fontSize: 20, fontWeight: 500, color: "#e0e0f0"}}>Video Region Tool</h1>
                    </div>
                    <label className="upload-label">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                             strokeWidth="2">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                            <polyline points="17 8 12 3 7 8"/>
                            <line x1="12" y1="3" x2="12" y2="15"/>
                        </svg>
                        Load video
                        <input type="file" accept="video/*" style={{display: "none"}} onChange={handleFileChange}/>
                    </label>
                </div>

                {/* Video stage */}
                <div className="vsb"
                     style={{position: "relative", width: "100%", aspectRatio: "16/9", overflow: "hidden"}}>
                    {/* Actual video (hidden when paused, canvas takes over) */}
                    <video
                        ref={videoRef}
                        src={videoSrc || undefined}
                        style={{
                            position: "absolute", inset: 0, width: "100%", height: "100%",
                            objectFit: "contain", background: "#000",
                            opacity: isPaused ? 0 : 1,
                            pointerEvents: "none",
                        }}
                    />

                    {/* Canvas showing frozen frame */}
                    <canvas
                        ref={canvasRef}
                        style={{
                            position: "absolute", inset: 0,
                            opacity: isPaused && videoSrc ? 1 : 0,
                            pointerEvents: "none",
                            objectFit: "contain",
                        }}
                    />

                    {/* Overlay for drawing */}
                    <canvas
                        ref={overlayRef}
                        style={{
                            position: "absolute", inset: 0,
                            opacity: isPaused && videoSrc ? 1 : 0,
                            cursor: isPaused && videoSrc ? "crosshair" : "default",
                            touchAction: "none",
                        }}
                        onMouseDown={onMouseDown}
                        onMouseMove={onMouseMove}
                        onMouseUp={onMouseUp}
                        onMouseLeave={onMouseUp}
                    />

                    {/* Empty state */}
                    {!videoSrc && (
                        <div style={{
                            position: "absolute", inset: 0, display: "flex", flexDirection: "column",
                            alignItems: "center", justifyContent: "center", gap: 12, color: "#3a3a58",
                        }}>
                            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                                 strokeWidth="1.5">
                                <polygon points="23 7 16 12 23 17 23 7"/>
                                <rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
                            </svg>
                            <span style={{fontSize: 13, letterSpacing: "0.06em"}}>Load a video file to start</span>
                        </div>
                    )}

                    {/* Pause hint */}
                    {videoSrc && !isPaused && (
                        <div style={{
                            position: "absolute", bottom: 12, left: "50%", transform: "translateX(-50%)",
                            background: "rgba(0,0,0,0.6)", padding: "4px 12px", borderRadius: 4,
                            fontSize: 11, color: "#8080b0", letterSpacing: "0.05em",
                        }}>
                            pause to draw selection
                        </div>
                    )}

                    {/* Drawing mode hint */}
                    {isPaused && videoSrc && mode === "idle" && (
                        <div style={{
                            position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)",
                            background: "rgba(0,0,0,0.65)", padding: "4px 12px", borderRadius: 4,
                            fontSize: 11, color: "#60d9a0", letterSpacing: "0.05em", whiteSpace: "nowrap",
                        }}>
                            ✦ drag to select region
                        </div>
                    )}
                </div>

                {/* Controls */}
                <div style={{marginTop: 12, display: "flex", flexDirection: "column", gap: 10}}>
                    {/* Seek bar */}
                    <div style={{display: "flex", alignItems: "center", gap: 10}}>
                        <span style={{fontSize: 11, color: "#5050a0", minWidth: 36}}>{formatTime(currentTime)}</span>
                        <input
                            type="range" min={0} max={1} step={0.001}
                            value={progress} onChange={handleSeek}
                            style={{flex: 1}}
                            disabled={!videoSrc}
                        />
                        <span style={{
                            fontSize: 11,
                            color: "#5050a0",
                            minWidth: 36,
                            textAlign: "right"
                        }}>{formatTime(duration)}</span>
                    </div>

                    {/* Buttons row */}
                    <div style={{display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap"}}>
                        <button className="ctrl-btn primary" onClick={handlePlayPause} disabled={!videoSrc}>
                            {isPaused ? "▶ play" : "⏸ pause"}
                        </button>

                        {mode === "done" && selection && (
                            <>
                                <button className="ctrl-btn danger" onClick={handleClearSelection}>✕ clear</button>
                                <span style={{fontSize: 11, color: "#5050a0", marginLeft: 4}}>selection:</span>
                                <span className="tag"
                                      style={{background: "#1a2a20", border: "1px solid #2a4a35", color: "#60d9a0"}}>
                  {selectionPx?.x},{selectionPx?.y} → {selectionPx?.w}×{selectionPx?.h}px
                </span>
                            </>
                        )}

                        {mode === "drawing" && (
                            <span className="tag"
                                  style={{background: "#1e1e2e", border: "1px solid #3a3a55", color: "#8080c0"}}>
                drawing...
              </span>
                        )}
                    </div>
                </div>

                {/* Selection details panel */}
                {mode === "done" && selection && selectionPx && (
                    <div className="vsb" style={{marginTop: 16, padding: "1rem 1.25rem"}}>
                        <div style={{fontSize: 11, letterSpacing: "0.1em", color: "#5050a0", marginBottom: 12}}>SELECTED
                            REGION
                        </div>
                        <div style={{display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12}}>
                            {[
                                ["x", selectionPx.x + "px"],
                                ["y", selectionPx.y + "px"],
                                ["width", selectionPx.w + "px"],
                                ["height", selectionPx.h + "px"],
                            ].map(([label, val]) => (
                                <div key={label} style={{
                                    background: "#12121a",
                                    border: "1px solid #22222f",
                                    borderRadius: 4,
                                    padding: "10px 14px"
                                }}>
                                    <div style={{
                                        fontSize: 10,
                                        color: "#5050a0",
                                        letterSpacing: "0.08em",
                                        marginBottom: 4
                                    }}>{label.toUpperCase()}</div>
                                    <div style={{fontSize: 16, fontWeight: 500, color: "#e0e0f0"}}>{val}</div>
                                </div>
                            ))}
                        </div>
                        <div style={{marginTop: 12, fontSize: 11, color: "#4a4a70"}}>
                            normalized:
                            x={selection.x.toFixed(4)} y={selection.y.toFixed(4)} w={selection.w.toFixed(4)} h={selection.h.toFixed(4)}
                        </div>
                        <button onClick={() => handleAnalysis()}
                                style={{fontSize: 11, letterSpacing: "0.1em", color: "#5050a0", margin: 12}}>RUN analyse
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

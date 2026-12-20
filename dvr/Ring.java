package local.roadlab.dvr;

import java.io.*;
import java.util.*;
import java.util.function.LongSupplier;

/** Single writer. Reserve space for every in-flight muxer before opening its file. */
final class Ring {
    static final long MB = 1024L * 1024, SLOT = 12 * MB, MARGIN = 512 * MB;
    static final long PAYLOAD = SLOT - MB; // leave room for MP4 tables and headers
    static final int MAX_SAMPLES = 600;
    static final String NAME = "r[0-9]{16}_c[0-3]";
    final File dir;
    final long limit, slot, margin;
    final LongSupplier free;
    private final ArrayDeque<File> closed = new ArrayDeque<>();
    private final Set<File> active = new HashSet<>();
    private long bytes, sequence;
    long evictions;

    Ring(File dir, long limit) throws IOException {
        this(dir, limit, SLOT, MARGIN, dir::getUsableSpace);
    }
    Ring(File dir, long limit, long slot, long margin, LongSupplier free) throws IOException {
        this.dir = dir;
        this.limit = limit;
        this.slot = slot;
        this.margin = margin;
        this.free = free;
        File[] files = dir.listFiles();
        if (files == null || limit < slot) throw new IOException("录像目录或容量无效");
        Arrays.sort(files, Comparator.comparing(File::getName));
        for (File f : files) {
            String n = f.getName();
            if (!f.isFile()) continue;
            if (n.matches(NAME + "[.]part")) remove(f);
            if (n.matches(NAME + "[.]mp4")) {
                closed.add(f);
                bytes += f.length();
                sequence = Math.max(sequence, Long.parseLong(n.substring(1,17)));
            }
        }
        makeRoom(0);
    }
    private void remove(File f) throws IOException {
        if (!f.delete()) throw new IOException("无法清理 " + f.getName());
    }
    long used() {
        long total = bytes;
        for (File f : active) total += f.length();
        return total;
    }
    int count() { return closed.size(); }
    private void makeRoom(int extra) throws IOException {
        long reserved = (active.size() + extra) * slot;
        if (reserved > limit) throw new IOException("分段预算不足");
        while (bytes + reserved > limit) {
            File oldest = closed.getFirst();
            long size = oldest.length();
            remove(oldest);
            closed.removeFirst();
            bytes -= size;
            evictions++;
        }
    }
    File begin(String id) throws IOException {
        if (!id.matches("[0-3]")) throw new IOException("无效通道");
        makeRoom(1);
        // Stop on low physical space instead of purging unrelated or recent recordings.
        if (free.getAsLong() < margin + (active.size()+1)*slot)
            throw new IOException("剩余空间不足，保留系统空间");
        sequence = Math.max(sequence+1, System.currentTimeMillis());
        File f = new File(dir,String.format(Locale.US,"r%016d_c%s.part",sequence,id));
        if (!f.createNewFile()) throw new IOException("文件名冲突");
        active.add(f);
        return f;
    }
    File finish(File f, boolean good) throws IOException {
        if (!active.contains(f)) throw new IOException("分段未打开");
        long size = f.length();
        if (!good || size == 0 || size > slot) {
            remove(f);
            active.remove(f);
            if (good) throw new IOException("无效分段长度 " + size);
            return null;
        }
        File dest = new File(dir, f.getName().replace(".part",".mp4"));
        if (dest.exists() || !f.renameTo(dest)) throw new IOException("封存分段失败");
        active.remove(f);
        closed.addLast(dest);
        bytes += size;
        return dest;
    }
}

package com.tohrumeow.osuwave.preview;

import java.io.*;
import java.util.function.*;
import java.util.ArrayDeque;
import java.util.concurrent.*;

final class LanDownload {
    interface Fetch {void download(int index,File file)throws Exception;}
    interface Store {void accept(int index,File file)throws Exception;}
    // Only the two live slots own temporary files. The caller commits them in
    // selection order on the library thread, even if the second finishes first.
    static void batch(int count,boolean parallel,File cache,BooleanSupplier closed,
                      Fetch fetch,Store store)throws Exception{
        if(!parallel||count<2){
            for(int i=0;i<count&&!closed.getAsBoolean();i++){
                File file=File.createTempFile("wave-",".zip",cache);
                try{
                    fetch.download(i,file);
                    if(!closed.getAsBoolean())store.accept(i,file);
                }finally{file.delete();}
            }
            return;
        }
        ExecutorService pool=Executors.newFixedThreadPool(2);
        java.util.concurrent.atomic.AtomicBoolean stopped=new java.util.concurrent.atomic.AtomicBoolean();
        class Part {
            final int index;
            final File file;
            final Future<?> job;
            Part(int i)throws IOException{
                index=i;
                file=File.createTempFile("wave-",".zip",cache);
                job=pool.submit(()->{
                    try{
                        if(!stopped.get()&&!closed.getAsBoolean())fetch.download(index,file);
                        return null;
                    }finally{if(stopped.get())file.delete();}
                });
            }
        }
        ArrayDeque<Part> slots=new ArrayDeque<>(2);
        try{
            int next=0;
            while(!closed.getAsBoolean()&&(next<count||!slots.isEmpty())){
                while(next<count&&slots.size()<2)slots.addLast(new Part(next++));
                Part first=slots.getFirst();
                try{first.job.get();}
                catch(ExecutionException e){
                    if(e.getCause() instanceof Exception)throw (Exception)e.getCause();
                    throw new IOException(e.getCause());
                }
                if(closed.getAsBoolean())break;
                store.accept(first.index,first.file);
                first.file.delete();
                slots.removeFirst();
            }
        }finally{
            stopped.set(true);
            for(Part part:slots)part.job.cancel(true);
            pool.shutdownNow();
            for(Part part:slots)part.file.delete();
        }
    }

    // Only an explicit empty response requests AAC fallback. A broken
    // connection must not turn a partial archive into a valid download.
    static boolean original(Read read,BooleanSupplier closed,String route,File file)throws Exception{
        for(int attempt=0;;attempt++){
            if(closed.getAsBoolean()||Thread.currentThread().isInterrupted())throw new IOException();
            try(FileOutputStream out=new FileOutputStream(file)){
                int n=read.fetch(route,out,32*1048576);
                if(file.length()!=n)throw new EOFException();
                return n>0;
            }catch(IOException e){
                if(attempt>0||closed.getAsBoolean()||Thread.currentThread().isInterrupted())throw e;
                Thread.sleep(300);
            }
        }
    }
    interface Read {int fetch(String path,OutputStream out,int limit)throws IOException;}
    // The local HTTPS endpoint accepts the entire ZIP. A peer can only serve chunks.
    static void copy(Read read,BooleanSupplier closed,String path,int bytes,boolean local,
                     boolean chunks,OutputStream file,IntConsumer progress)throws Exception{
        class Sink extends OutputStream {
            int offset,percent;
            public void write(int b)throws IOException{write(new byte[]{(byte)b},0,1);}
            public void write(byte[] b,int at,int n)throws IOException{
                if(n>bytes-offset)throw new IOException("Unexpected ZIP length");
                file.write(b,at,n);
                offset+=n;
                int next=(int)(100L*offset/bytes);
                if(next!=percent){percent=next;progress.accept(next);}
            }
        }
        if(bytes<=0)throw new IOException("Empty ZIP");
        Sink out=new Sink();
        if(local){
            try{
                if(read.fetch(path,out,bytes)!=bytes||out.offset!=bytes)throw new EOFException();
                return;
            }catch(IOException e){
                if(!chunks||closed.getAsBoolean()||out.offset==bytes)throw e;
            }
        }
        int attempt=0;
        while(out.offset<bytes){
            if(closed.getAsBoolean())throw new IOException();
            int start=out.offset,n=Math.min(1048576,bytes-start);
            ByteArrayOutputStream part=new ByteArrayOutputStream(n);
            try{
                if(read.fetch(path+"/"+start,part,n)!=n||part.size()!=n)throw new EOFException();
            }catch(IOException e){
                if(closed.getAsBoolean()||++attempt>3)throw e;
                Thread.sleep(600L*attempt);
                continue;
            }
            part.writeTo(out);
            attempt=0;
        }
    }
}

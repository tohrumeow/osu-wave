package com.tohrumeow.osuwave.preview;
import java.io.*;
import java.util.*;

public class LanDownloadTest {
    public static void main(String[] args)throws Exception{
        byte[] zip=new byte[3*1048576+129];
        new Random(12).nextBytes(zip);
        for(int mode=0;mode<3;mode++){
            boolean interrupted=mode==1;
            List<String> routes=new ArrayList<>();
            ByteArrayOutputStream file=new ByteArrayOutputStream();
            List<Integer> progress=new ArrayList<>();
            LanDownload.copy((route,out,limit)->{
                routes.add(route);
                if(route.equals("/zip/5")){
                    if(interrupted){out.write(zip,0,234567);throw new EOFException();}
                    out.write(zip);
                }else out.write(zip,Integer.parseInt(route.substring(7)),limit);
                return limit;
            },()->false,"/zip/5",zip.length,mode!=2,true,file,progress::add);
            assert Arrays.equals(zip,file.toByteArray());
            assert progress.get(progress.size()-1)==100;
            if(mode==0)assert routes.size()==1;
            if(mode==1)assert routes.get(1).equals("/zip/5/234567");
            if(mode==2)assert routes.size()==4&&routes.get(0).equals("/zip/5/0");
        }
        File cache=java.nio.file.Files.createTempDirectory("pull-").toFile();
        try{
            java.util.concurrent.CountDownLatch second=new java.util.concurrent.CountDownLatch(1);
            List<Integer> order=new ArrayList<>();
            java.util.concurrent.atomic.AtomicInteger active=new java.util.concurrent.atomic.AtomicInteger();
            java.util.concurrent.atomic.AtomicInteger peak=new java.util.concurrent.atomic.AtomicInteger();
            LanDownload.batch(1504,true,cache,()->false,(i,file)->{
                try{
                    peak.accumulateAndGet(active.incrementAndGet(),Math::max);
                    if(i==0&&!second.await(2,java.util.concurrent.TimeUnit.SECONDS))throw new AssertionError("No overlap");
                    if(i==1)second.countDown();
                    try(DataOutputStream out=new DataOutputStream(new FileOutputStream(file))){out.writeInt(i);}
                }finally{active.decrementAndGet();}
            },(i,file)->{
                assert i==order.size();
                try(DataInputStream in=new DataInputStream(new FileInputStream(file))){assert in.readInt()==i;}
                order.add(i);
            });
            assert peak.get()==2&&order.size()==1504&&cache.list().length==0;
            boolean[] closed={false};
            LanDownload.batch(5,true,cache,()->closed[0],(i,file)->{},(i,file)->{
                assert i==0;closed[0]=true;
            });
            assert cache.list().length==0;
            try{
                LanDownload.batch(4,true,cache,()->false,(i,file)->{if(i==1)throw new EOFException();},
                    (i,file)->{assert i==0;});
                throw new AssertionError("Lost error");
            }catch(EOFException expected){}
            assert cache.list().length==0;
            File saved=new File(cache,"saved");
            int[] calls={0};
            boolean available=LanDownload.original((path,out,limit)->{
                if(++calls[0]==1){out.write(zip,0,45);throw new EOFException();}
                out.write(zip);
                return zip.length;
            },()->false,"/import/1",saved);
            assert available&&calls[0]==2&&Arrays.equals(zip,java.nio.file.Files.readAllBytes(saved.toPath()));
            assert !LanDownload.original((path,out,limit)->0,()->false,"/import/1",saved);
            assert saved.length()==0;
            saved.delete();
        }finally{cache.delete();}
        System.out.println("PASS two slots, 1504 ordered downloads, cancel, retry and AAC fallback");
        System.out.println("PASS single LAN request, interrupted transfer resume and peer chunks");
    }
}

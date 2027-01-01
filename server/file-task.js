import { fork } from 'node:child_process';

// 独立 Node 进程隔离 WASM 的内部线程、转换内存和临时文件系统。
// IPC 传递内存字节，命令行不含用户文件名、路径或正文。
export function fileTask(module,data) {
  return new Promise((resolve,reject)=>{
    const child=fork(module,[],{
      serialization:'advanced', stdio:['ignore','ignore','ignore','ipc'],
      execArgv:['--v8-pool-size=2','--wasm-num-compilation-tasks=2'], windowsHide:true,
    });
    let done=false;
    const finish=(error,result)=>{
      if(done)return;
      done=true;
      clearTimeout(timer);
      child.kill();
      if(error)reject(error);
      else resolve(result);
    };
    const timer=setTimeout(()=>finish(new Error('TIMEOUT')),60000);
    child.once('message',result=>finish(null,result));
    child.once('error',finish);
    child.once('exit',()=>finish(new Error('CONVERSION_FAILED')));
    child.send(data);
  });
}

import {defineConfig} from 'vite'

export default defineConfig({
  publicDir:false,
  plugins:[{
    name:'hand-studio-home',
    configureServer(server){
      server.middlewares.use((req,res,next)=>{
        if(req.url==='/')req.url='/hand-studio.html'
        next()
      })
    }
  }],
  server:{host:'127.0.0.1',port:5861,strictPort:true},
  build:{outDir:'output/hand-studio',rollupOptions:{input:'hand-studio.html'}}
})

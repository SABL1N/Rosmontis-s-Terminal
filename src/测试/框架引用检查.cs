// 使用 Mono.Cecil 0.11.6 做静态检查。仅从传入的两个目录取依赖，阻止回退到宿主运行库。
// 参数依次为待测 EXE、Microsoft.NETFramework.ReferenceAssemblies.net48 的 v4.8 目录、WebView2 的 lib/net462 目录。
using System;
using System.IO;
using System.Collections.Generic;
using Mono.Cecil;

sealed class Net48References : IAssemblyResolver {
    readonly Dictionary<string,AssemblyDefinition> loaded=new Dictionary<string,AssemblyDefinition>();
    readonly string[] paths;
    Net48References(string framework,string sdk){paths=new[]{framework,sdk};}
    public AssemblyDefinition Resolve(AssemblyNameReference id){return Resolve(id,new ReaderParameters());}
    public AssemblyDefinition Resolve(AssemblyNameReference id,ReaderParameters p){
        AssemblyDefinition found;
        if(loaded.TryGetValue(id.FullName,out found))return found;
        foreach(var dir in paths){
            var path=Path.Combine(dir,id.Name+".dll");
            if(!File.Exists(path))continue;
            p.AssemblyResolver=this;
            found=AssemblyDefinition.ReadAssembly(path,p);
            if(found.Name.FullName!=id.FullName)throw new InvalidDataException("Reference identity mismatch "+id.FullName+" / "+found.Name.FullName);
            loaded.Add(id.FullName,found);
            return found;
        }
        throw new AssemblyResolutionException(id);
    }
    public void Dispose(){foreach(var a in loaded.Values)a.Dispose();}
    static int Main(string[] args){
        if(args.Length!=3){Console.Error.WriteLine("check_net48.exe <app.exe> <v4.8> <lib/net462>");return 2;}
        int missing=0,types=0,members=0,calls=0;
        using(var resolver=new Net48References(args[1],args[2]))
        using(var module=ModuleDefinition.ReadModule(args[0],new ReaderParameters{AssemblyResolver=resolver})){
            foreach(var a in module.AssemblyReferences)resolver.Resolve(a);
            foreach(var t in module.GetTypeReferences()){
                types++;
                if(t.Resolve()==null){Console.Error.WriteLine("Missing type "+t.FullName);missing++;}
            }
            foreach(var m in module.GetMemberReferences()){
                members++;
                if(m.Resolve()==null){Console.Error.WriteLine("Missing member "+m.FullName);missing++;}
            }
            foreach(var type in module.GetTypes())foreach(var method in type.Methods){
                if(!method.HasBody)continue;
                foreach(var ins in method.Body.Instructions){
                    var m=ins.Operand as MethodReference;
                    if(m==null)continue;
                    if(m.Name=="SplitFields"&&m.DeclaringType.Name=="Program")Console.WriteLine("Field reader: "+type.FullName+"."+method.Name);
                    if(m.Name!="Split"||m.DeclaringType.FullName!="System.String")continue;
                    Console.WriteLine(type.FullName+"."+method.Name+" -> "+m.FullName);
                    if(m.Parameters.Count==0||m.Parameters[0].ParameterType.FullName!="System.Char[]")missing++;
                    calls++;
                }
            }
            if(calls==0)throw new InvalidDataException("Field separator not tested");
            Console.WriteLine("Assemblies {0}, types {1}, members {2}, errors {3}",module.AssemblyReferences.Count,types,members,missing);
        }
        return missing==0?0:1;
    }
}

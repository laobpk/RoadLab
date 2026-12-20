"""Blender batch studio for the same GLB that supplies RoadLab's model streams."""
import bpy as b, math, sys
from pathlib import Path
from mathutils import Vector
b.ops.wm.read_factory_settings(use_empty=True)
out=Path(__file__).resolve().parent/'build'/'lk03'
champion='--champion' in sys.argv
nameplate='RoadLab-03-2025' if champion else 'RoadLab-03'
b.ops.import_scene.gltf(filepath=str(out/(nameplate+'.glb')))
scene=b.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=40
scene.cycles.max_bounces=5
scene.cycles.use_denoising=True
try:
    prefs=b.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type='OPTIX'
    prefs.get_devices()
    enabled=False
    for d in prefs.devices:
        d.use=d.type=='OPTIX'
        enabled|=d.use
    if enabled:scene.cycles.device='GPU'
except Exception as e:print('Cycles CPU',e)
scene.render.resolution_x=1920
scene.render.resolution_y=1080
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.world=b.data.worlds.new("Blue hour")
scene.world.use_nodes=True
scene.world.node_tree.nodes.get("Background").inputs['Color'].default_value=(.075,.098,.148,1)
scene.world.node_tree.nodes.get("Background").inputs['Strength'].default_value=.32
for mat in list(b.data.materials):
    bs=next((n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED'),None) if mat.node_tree else None
    if not bs:continue
    if mat.name in ['Glacier','Glass','Obsidian','Lens']:
        bs.inputs['Coat Weight'].default_value=.57 if mat.name=='Glacier' else .37
        bs.inputs['Coat Roughness'].default_value=.12
    if mat.name in ['Glass','Obsidian']:
        bs.inputs['Base Color'].default_value=(.006,.01,.015,1)
        bs.inputs['Specular IOR Level'].default_value=.24
    if mat.name=='Tyre':bs.inputs['Specular IOR Level'].default_value=.21
    if mat.name=='Carbon':
        graph=mat.node_tree
        # Woven twill, in local part coordinates so the weave follows the wing.
        tex=graph.nodes.new('ShaderNodeTexCoord')
        weave=graph.nodes.new('ShaderNodeTexChecker')
        weave.inputs['Scale'].default_value=213
        weave.inputs['Color1'].default_value=(.007,.009,.012,1)
        weave.inputs['Color2'].default_value=(.03,.034,.04,1)
        mapping=graph.nodes.new('ShaderNodeMapping')
        mapping.inputs['Rotation'].default_value=(.1,0,.73)
        mapping.inputs['Scale'].default_value=(1,1.7,1)
        graph.links.new(tex.outputs['Object'],mapping.inputs['Vector'])
        graph.links.new(mapping.outputs['Vector'],weave.inputs['Vector'])
        graph.links.new(weave.outputs['Color'],bs.inputs['Base Color'])
        bs.inputs['Coat Weight'].default_value=.32
    if mat.name in ['DRL','Beam','Tail','Left','Right','Reverse']:
        bs.inputs['Emission Strength'].default_value={'DRL':6,'Beam':3,'Tail':2.3}.get(mat.name,0)
    if mat.name in ['Left','Right','Reverse','Stop']:bs.inputs['Base Color'].default_value=(.04,.014,.012,1)
def material(name,base,r=.5):
    m=b.data.materials.new(name);m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*base,1)
    p.inputs['Roughness'].default_value=r
    return m
def point(o,target):
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
def area(name,p,target,energy,sx,sy,tint,visible=False):
    light=b.data.lights.new(name,'AREA');light.energy=energy;light.shape='RECTANGLE'
    light.size=sx;light.size_y=sy;light.color=tint
    lamp=b.data.objects.new(name,light);scene.collection.objects.link(lamp)
    lamp.location=p;point(lamp,target)
    return lamp
def camera(name,location,aim,lens):
    data=b.data.cameras.new(name);cam=b.data.objects.new(name,data)
    scene.collection.objects.link(cam);cam.location=location
    point(cam,aim);cam.data.lens=lens
    return cam
front=camera('01 / Front',(-6.62,8.61,1.93),(0,.119,.671),77)
back=camera('02 / Rear',(-7.41,-8.42,2.26),(0,-.163,.67),77)
portrait=camera('03 / Side',(-14.5,.08,1.2),(0,0,.7),92)
if champion:
    detail=camera('04 / Sport wing',(-2.56,-4.08,2.18),(0,-2.16,1.037),69)
# Neutral charcoal studio with a textured polished floor.
# Continuous curved cyclorama. All cameras sit inside its 17 m flat radius.
def studio_floor():
    n=128
    profile=[(.01,0),(17,0)]+[(17+5*math.sin(i*math.pi/48),5*(1-math.cos(i*math.pi/48))) for i in range(1,25)]+[(22,18)]
    verts=[(r*math.cos(a*math.tau/n),r*math.sin(a*math.tau/n),z-.003) for r,z in profile for a in range(n)]
    faces=[tuple(range(n))]
    for k in range(len(profile)-1):
        for i in range(n):
            p,q=k*n+i,k*n+(i+1)%n
            faces.append((p,p+n,q+n,q))
    mesh=b.data.meshes.new("Cyclorama")
    mesh.from_pydata(verts,[],faces)
    for poly in mesh.polygons:poly.use_smooth=True
    floor=b.data.objects.new('Cyclorama',mesh)
    scene.collection.objects.link(floor)
    return floor
floor=studio_floor()
concrete=material('Porcelain',(.032,.046,.064),.28)
floor.data.materials.append(concrete)
tree=concrete.node_tree
noise=tree.nodes.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=7800
bump=tree.nodes.new('ShaderNodeBump');bump.inputs['Strength'].default_value=.13
bump.inputs['Distance'].default_value=.006
tree.links.new(noise.outputs['Fac'],bump.inputs['Height'])
tree.links.new(bump.outputs['Normal'],tree.nodes.get('Principled BSDF').inputs['Normal'])
area('Overhead sail',(1.45,0,5.8),(0,0,.4),330,1.8,6.8,(.98,.996,1))
area('White strip',(-3.8,1.1,3.85),(0,0,.7),310,6,.31,(.9,.95,1))
area('Sill',(-5,-1,.68),(0,0,.45),57,4,.21,(1,.77,.63))
area('Ice rim',(3,-2.82,3.7),(0,.4,.65),340,3,.37,(.54,.78,1))
area('Edge strip',(-4.45,-1.92,2.5),(0,-.3,1.0),115,4,.17,(.83,.9,1))
area('Cyclorama blue',(10,-10,4.5),(15,-15,1.6),710,7,2,(.34,.54,.85))
area('Cyclorama amber',(11,10,4.5),(16,15,1.7),620,6,2,(1,.45,.32))
area('Orange edge',(1.1,4.95,2.62),(0,0,.81),355,2.6,.62,(1,.76,.52))
area('Roof rim',(-2,-4.55,3.75),(0,0,.68),265,4,.51,(.66,.85,1))
area('Front face',(-4.3,4.15,1.71),(0,0,.41),75,2,2,(.95,.98,1))
area('Studio pool',(3.89,-5,4.2),(4,-5,0),900,4,3,(.38,.57,.81))
area('Studio pool back',(5,4.5,4.6),(5,4.5,0),800,4,4,(.38,.59,.91))
scene.camera=front
b.context.preferences.filepaths.save_version=0
if '--draft' in sys.argv:
    scene.render.resolution_percentage=52
    scene.cycles.samples=6
else:
    b.ops.wm.save_as_mainfile(filepath=str(out/(nameplate+'.blend')))
views=[(front,'front'),(back,'rear'),(portrait,'profile')]
if champion:views.append((detail,'wing'))
for cam,name in views:
    if champion:name='2025-'+name
    if '--draft' in sys.argv:name='draft_'+name
    scene.camera=cam
    scene.render.filepath=str(out/(name+'.png'))
    b.ops.render.render(write_still=True)


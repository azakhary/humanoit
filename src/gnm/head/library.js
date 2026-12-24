import {decodePerson} from '../likeness/person.js'
import {lashSettings} from '../../portrait/head-properties.js'
import {finish} from './finish.js'
import people from './starters.json' with {type:'json'}

// Whole faces to start from and to blend with, women and men of different ages from
// different regions. scripts/gnm/starters.mjs draws their shapes. The colours belong to
// the person too, and are applied when the face is picked.
const looks={
  juno:{skin:'#cf9b78',lipColor:'#b0605c',browDensity:74,browColor:'#2b1d18',eyeColor:'#5b3a20'},
  rowan:{skin:'#d5a083',lipColor:'#a8665e',browDensity:78,browColor:'#8d837b',eyeColor:'#6c7f86',skinLines:70,skinSpots:14,skinFlush:45},
  imani:{skin:'#6f4430',lipColor:'#7c4440',browDensity:62,browColor:'#1d1412',eyeColor:'#3a2415'},
  soren:{skin:'#e2b195',lipColor:'#b56e68',browDensity:66,browColor:'#7a5d43',eyeColor:'#5f87a6',skinFlush:40},
  mei:{skin:'#e3b797',lipColor:'#b8605f',browDensity:58,browColor:'#2a201d',eyeColor:'#40291a'},
  tomas:{skin:'#c18d69',lipColor:'#9c5a54',browDensity:84,browColor:'#1f1715',eyeColor:'#3e2716'},
  amara:{skin:'#8c5a3e',lipColor:'#8f4f49',browDensity:50,browColor:'#241a17',eyeColor:'#4a2d1a',skinLines:35},
  elias:{skin:'#553322',lipColor:'#63383a',browDensity:78,browColor:'#15100f',eyeColor:'#33200f',beardColor:'#15100f',beardDensity:18,beardLengthMm:.4},
  yuna:{skin:'#ecc6ac',lipColor:'#c26a68',browDensity:64,browColor:'#4a3428',eyeColor:'#5a3a22'},
  omar:{skin:'#b98460',lipColor:'#93564f',browDensity:92,browColor:'#2a2220',eyeColor:'#4a2e1a',skinLines:45,beardColor:'#2a2220',beardDensity:55,beardLength:10,beardLengthMm:1.7},
  freya:{skin:'#e6bba6',lipColor:'#c07470',browDensity:46,browColor:'#8a6a4c',eyeColor:'#6f8ba0',skinFreckles:45,skinFlush:42},
  dario:{skin:'#d3a07d',lipColor:'#ab6460',browDensity:88,browColor:'#2a1c16',eyeColor:'#5d6a3c',beardColor:'#2a1c16',beardDensity:26,beardLengthMm:.4}
}

// Faces fitted to a person carry that person in their id, so they need no list.
const recent=8
class Faces extends Map{
  constructor(make){super();this.make=make;this.people=new Map()}
  get(id){
    if(super.has(id))return super.get(id)
    if(!this.people.has(id)){
      const person=decodePerson(id)
      if(!person)return
      if(this.people.size>=recent)this.people.delete(this.people.keys().next().value)
      this.people.set(id,this.make(id,person))
    }
    return this.people.get(id)
  }
}

export function addFaces(db){
  const markers=Object.entries(db.markers).filter(([name])=>name.startsWith('landmark_')).map(([,vertex])=>vertex)
  db.identities=new Faces((id,person)=>{
    let patches
    return {id,name:'Fitted face',markers,get patches(){return patches??=db.face(person)}}
  })
  const {skin,lips,eyes,lashes}=finish,shaded={...skin,...lips,...eyes,creatorLashes:lashSettings(lashes)}
  return Object.fromEntries(Object.entries(looks).map(([name,look])=>{
    const id='gnm:face:'+name,label=name[0].toUpperCase()+name.slice(1),{shape,eyes,points}=people[name]
    let patches
    db.identities.set(id,{id,name:label,markers,get patches(){return patches??=db.face({shape:Float64Array.from(shape),eyes,points:Float64Array.from(points)})}})
    return [id,{id,name:label,label,faceId:label,thumb:'gnm-'+name,look:{...shaded,...look}}]
  }))
}
